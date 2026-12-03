import { Router } from "express";
import crypto from "crypto";
import net from "net";
import { pool } from "../db/pool";
import { extractClientIp, recordAuditLog } from "../middleware/auth";
import { sendGameOtpEmail } from "../services/mailService";

export const gameGateRouter = Router();
const GAME_COOKIE_NAME = "elevator_gate_session";

function hashValue(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function normalizeIp(ip: string): string {
  return ip.trim().replace(/^::ffff:/i, "").toLowerCase();
}

export async function isIpAllowed(rawIp: string): Promise<boolean> {
  const clientIp = normalizeIp(rawIp);
  if (!clientIp || clientIp === "unknown") return false;

  // Allow internal Docker bridge subnet (172.x.x.x) only if direct localhost check
  const { rows } = await pool.query<{ ip_address: string }>(
    "SELECT ip_address FROM devops_allowed_ips WHERE is_active = TRUE"
  );

  for (const row of rows) {
    const allowed = normalizeIp(row.ip_address);
    if (!allowed) continue;
    if (allowed.endsWith(":") || allowed.endsWith(".")) {
      if (clientIp.startsWith(allowed)) return true;
    } else if (clientIp === allowed) {
      return true;
    }
  }
  return false;
}

// 1. Nginx auth_request endpoint:
//    - 200 if IP IS in devops_allowed_ips (straight into the Game)
//    - 403 if IP is NOT in devops_allowed_ips (user sees NOTHING)
gameGateRouter.get("/check", async (req, res) => {
  const clientIp = normalizeIp(extractClientIp(req));

  try {
    const ipOk = await isIpAllowed(clientIp);
    if (!ipOk) {
      res.status(403).json({ status: "FORBIDDEN", message: "IP not in whitelist" });
      return;
    }

    res.status(200).json({ status: "OK", ip: clientIp });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

// 2. Request 6-digit OTP for Game Tester Email (only if IP & Email are both whitelisted)
gameGateRouter.post("/request-otp", async (req, res) => {
  const clientIp = normalizeIp(extractClientIp(req));
  const email = String(req.body?.email || "").trim().toLowerCase();

  try {
    const ipOk = await isIpAllowed(clientIp);
    if (!ipOk) {
      res.status(403).json({ status: "FORBIDDEN", message: "Access denied" });
      return;
    }

    if (!email || !email.includes("@")) {
      res.status(400).json({ status: "ERROR", message: "Valid email is required" });
      return;
    }

    const wlRes = await pool.query(
      "SELECT id FROM devops_game_whitelist WHERE LOWER(email) = $1 AND is_active = TRUE LIMIT 1",
      [email]
    );
    if (wlRes.rows.length === 0) {
      await recordAuditLog({
        userId: null,
        username: email,
        action: "GAME_OTP_REJECTED",
        target: "elevator.didinova.com",
        details: "Email not in game whitelist",
        clientIp,
        status: "DENIED",
      });
      res.status(403).json({
        status: "FORBIDDEN",
        message: "This email is not authorized for Elevator Survival access.",
      });
      return;
    }

    // 60s cooldown per email
    const recentRes = await pool.query(
      "SELECT id FROM devops_game_otps WHERE email = $1 AND created_at > NOW() - INTERVAL '60 seconds' LIMIT 1",
      [email]
    );
    if (recentRes.rows.length > 0) {
      res.status(429).json({
        status: "RATE_LIMITED",
        message: "Please wait 60 seconds before requesting another OTP code.",
      });
      return;
    }

    const otpCode = String(crypto.randomInt(100000, 999999));
    const otpHash = hashValue(otpCode);

    await pool.query(
      `INSERT INTO devops_game_otps (email, ip_address, otp_hash, expires_at)
       VALUES ($1, $2, $3, NOW() + INTERVAL '10 minutes')`,
      [email, clientIp, otpHash]
    );

    const sent = await sendGameOtpEmail({ to: email, otpCode, clientIp });
    if (!sent) {
      res.status(503).json({
        status: "ERROR",
        message: "Email service is not configured on the server.",
      });
      return;
    }

    await recordAuditLog({
      userId: null,
      username: email,
      action: "GAME_OTP_SENT",
      target: "elevator.didinova.com",
      clientIp,
      status: "SUCCESS",
    });

    res.json({
      status: "OK",
      message: "A 6-digit verification code has been sent to your email.",
    });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

// 3. Verify 6-digit OTP and issue host-only IP-bound session cookie for elevator.didinova.com
gameGateRouter.post("/verify-otp", async (req, res) => {
  const clientIp = normalizeIp(extractClientIp(req));
  const email = String(req.body?.email || "").trim().toLowerCase();
  const otpCode = String(req.body?.otpCode || "").trim();
  const isHttps = req.headers["x-forwarded-proto"] === "https" || req.secure;

  try {
    const ipOk = await isIpAllowed(clientIp);
    if (!ipOk) {
      res.status(403).json({ status: "FORBIDDEN", message: "Access denied" });
      return;
    }

    if (!email || !otpCode) {
      res.status(400).json({ status: "ERROR", message: "Email and 6-digit OTP are required" });
      return;
    }

    const otpHash = hashValue(otpCode);
    const otpRes = await pool.query<{ id: number }>(
      `SELECT id FROM devops_game_otps
       WHERE email = $1 AND otp_hash = $2 AND used_at IS NULL AND expires_at > NOW()
       ORDER BY id DESC LIMIT 1`,
      [email, otpHash]
    );

    if (otpRes.rows.length === 0) {
      res.status(400).json({ status: "ERROR", message: "Invalid or expired OTP code" });
      return;
    }

    await pool.query("UPDATE devops_game_otps SET used_at = CURRENT_TIMESTAMP WHERE id = $1", [
      otpRes.rows[0].id,
    ]);

    const rawSessionToken = crypto.randomBytes(32).toString("hex");
    const sessionHash = hashValue(rawSessionToken);

    await pool.query(
      `INSERT INTO devops_game_sessions (email, session_token_hash, bound_ip, user_agent, expires_at, last_used_at)
       VALUES ($1, $2, $3, $4, NOW() + INTERVAL '7 days', CURRENT_TIMESTAMP)`,
      [email, sessionHash, clientIp, String(req.headers["user-agent"] || "")]
    );

    res.cookie(GAME_COOKIE_NAME, rawSessionToken, {
      httpOnly: true,
      secure: isHttps,
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: "/",
    });

    await recordAuditLog({
      userId: null,
      username: email,
      action: "GAME_ACCESS_GRANTED",
      target: "elevator.didinova.com",
      details: `Bound to IP ${clientIp}`,
      clientIp,
      status: "SUCCESS",
    });

    res.json({ status: "OK", message: "Verification successful" });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

// 4. Public Tester Access Request (captures email + client IP + optional dual-stack IPv4/IPv6)
gameGateRouter.post("/request-access", async (req, res) => {
  const clientIp = normalizeIp(extractClientIp(req));
  const email = String(req.body?.email || "").trim().toLowerCase();
  const testerName = String(req.body?.testerName || "").trim().slice(0, 120);
  const note = String(req.body?.note || "").trim().slice(0, 255);
  const rawIpv4 = normalizeIp(String(req.body?.ipv4 || ""));
  const rawIpv6 = normalizeIp(String(req.body?.ipv6 || ""));

  const ipv4 = net.isIPv4(rawIpv4) ? rawIpv4 : "";
  const ipv6 = net.isIPv6(rawIpv6) ? rawIpv6 : "";

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ status: "ERROR", message: "Valid email is required" });
    return;
  }

  try {
    // Rate-limit: 1 request per 60s per email or client IP
    const recentRes = await pool.query(
      `SELECT id FROM devops_game_access_requests
       WHERE (email = $1 OR client_ip = $2)
         AND created_at > NOW() - INTERVAL '60 seconds'
       LIMIT 1`,
      [email, clientIp]
    );
    if (recentRes.rows.length > 0) {
      res.status(429).json({
        status: "RATE_LIMITED",
        message: "Request already submitted recently. Please wait 60 seconds.",
      });
      return;
    }

    const { rows } = await pool.query(
      `INSERT INTO devops_game_access_requests
        (email, tester_name, note, client_ip, ipv4, ipv6, user_agent, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING')
       RETURNING id, email, client_ip, ipv4, ipv6, status, created_at`,
      [
        email,
        testerName,
        note,
        clientIp,
        ipv4,
        ipv6,
        String(req.headers["user-agent"] || "").slice(0, 500),
      ]
    );

    await recordAuditLog({
      userId: null,
      username: email,
      action: "TESTER_ACCESS_REQUESTED",
      target: "elevator.didinova.com",
      details: `clientIp=${clientIp}, ipv4=${ipv4 || "-"}, ipv6=${ipv6 || "-"}`,
      clientIp,
      status: "SUCCESS",
    });

    res.status(201).json({
      status: "OK",
      message: "Access request submitted! Admin will review and approve your IP shortly.",
      request: rows[0],
    });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});
