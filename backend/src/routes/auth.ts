import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { pool } from "../db/pool";
import {
  AuthRequest,
  COOKIE_NAME,
  JWT_SECRET,
  extractClientIp,
  recordAuditLog,
  requireAuth,
} from "../middleware/auth";
import { isEmailOtpConfigured, sendOtpEmail } from "../services/mailService";

export const authRouter = Router();
const DEVICE_COOKIE_NAME = "devops_device";

function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function parseDeviceName(ua: string): string {
  if (!ua) return "Unknown Device";
  let browser = "Browser";
  if (ua.includes("Edg/")) browser = "Microsoft Edge";
  else if (ua.includes("Chrome/")) browser = "Google Chrome";
  else if (ua.includes("Firefox/")) browser = "Mozilla Firefox";
  else if (ua.includes("Safari/")) browser = "Safari";
  else if (ua.includes("curl/")) browser = "curl CLI";

  let os = "Unknown OS";
  if (ua.includes("Windows")) os = "Windows";
  else if (ua.includes("Mac OS")) os = "macOS";
  else if (ua.includes("iPhone") || ua.includes("iPad")) os = "iOS";
  else if (ua.includes("Android")) os = "Android";
  else if (ua.includes("Linux")) os = "Linux";

  return `${browser} on ${os}`;
}

function issueSessionCookie(res: any, user: { id: number; username: string; role: string }, isHttps: boolean) {
  const token = jwt.sign(
    { sub: user.id, username: user.username, role: user.role },
    JWT_SECRET,
    { expiresIn: "12h" }
  );
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: isHttps,
    sameSite: "lax",
    maxAge: 12 * 60 * 60 * 1000,
    path: "/",
  });
}

function issueDeviceCookie(res: any, rawDeviceToken: string, isHttps: boolean) {
  res.cookie(DEVICE_COOKIE_NAME, rawDeviceToken, {
    httpOnly: true,
    secure: isHttps,
    sameSite: "lax",
    maxAge: 30 * 24 * 60 * 60 * 1000,
    path: "/",
  });
}

authRouter.post("/login", async (req, res) => {
  const { username, password } = req.body || {};
  const clientIp = extractClientIp(req);
  const country = String(req.headers["cf-ipcountry"] || "VN");
  const deviceName = parseDeviceName(String(req.headers["user-agent"] || ""));
  const isHttps = req.headers["x-forwarded-proto"] === "https" || req.secure;

  if (!username || !password) {
    res.status(400).json({ status: "ERROR", message: "Username and password are required" });
    return;
  }

  try {
    const result = await pool.query<{
      id: number;
      username: string;
      email: string;
      full_name: string;
      password_hash: string;
      role: string;
      is_active: boolean;
    }>(
      "SELECT id, username, email, full_name, password_hash, role, is_active FROM devops_users WHERE LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($1) LIMIT 1",
      [String(username).trim()]
    );

    const user = result.rows[0];
    if (!user || !user.is_active) {
      await recordAuditLog({
        userId: null,
        username: String(username),
        action: "LOGIN_FAILED",
        target: "devops-portal",
        details: "Invalid account or inactive",
        clientIp,
        status: "FAILED",
      });
      res.status(401).json({ status: "ERROR", message: "Invalid credentials" });
      return;
    }

    const valid = await bcrypt.compare(String(password), user.password_hash);
    if (!valid) {
      await recordAuditLog({
        userId: user.id,
        username: user.username,
        action: "LOGIN_FAILED",
        target: "devops-portal",
        details: "Incorrect password",
        clientIp,
        status: "FAILED",
      });
      res.status(401).json({ status: "ERROR", message: "Invalid credentials" });
      return;
    }

    // Check existing trusted device cookie (skip challenge for automated curl tests only if already trusted)
    const rawCookieDevice = req.cookies?.[DEVICE_COOKIE_NAME];
    if (rawCookieDevice) {
      const tokenHash = hashToken(rawCookieDevice);
      const devRes = await pool.query<{ id: number; status: string; expires_at: Date }>(
        "SELECT id, status, expires_at FROM devops_trusted_devices WHERE user_id = $1 AND device_token_hash = $2 LIMIT 1",
        [user.id, tokenHash]
      );
      const dev = devRes.rows[0];
      if (dev && dev.status === "APPROVED" && new Date(dev.expires_at) > new Date()) {
        await pool.query(
          "UPDATE devops_trusted_devices SET last_used_at = CURRENT_TIMESTAMP, ip_address = $1, country = $2 WHERE id = $3",
          [clientIp, country, dev.id]
        );
        await pool.query("UPDATE devops_users SET last_login_at = CURRENT_TIMESTAMP WHERE id = $1", [
          user.id,
        ]);
        issueSessionCookie(res, user, isHttps);
        await recordAuditLog({
          userId: user.id,
          username: user.username,
          action: "LOGIN_SUCCESS",
          target: "devops-portal",
          details: `Trusted device #${dev.id} (${deviceName})`,
          clientIp,
          status: "SUCCESS",
        });
        res.json({
          status: "OK",
          user: {
            id: user.id,
            username: user.username,
            email: user.email,
            fullName: user.full_name,
            role: user.role,
          },
        });
        return;
      }
      if (dev && dev.status === "REVOKED") {
        await recordAuditLog({
          userId: user.id,
          username: user.username,
          action: "LOGIN_BLOCKED",
          target: `device#${dev.id}`,
          details: "Device was revoked",
          clientIp,
          status: "DENIED",
        });
      }
    }

    // Bootstrap only if SMTP is not configured and user has 0 approved devices
    const approvedCountRes = await pool.query<{ count: string }>(
      "SELECT COUNT(*) AS count FROM devops_trusted_devices WHERE user_id = $1 AND status = 'APPROVED'",
      [user.id]
    );
    const hasAnyApproved = Number(approvedCountRes.rows[0]?.count || 0) > 0;

    const newRawToken = crypto.randomBytes(32).toString("hex");
    const newTokenHash = hashToken(newRawToken);

    if (!hasAnyApproved && !isEmailOtpConfigured()) {
      const ins = await pool.query<{ id: number }>(
        `INSERT INTO devops_trusted_devices (user_id, device_token_hash, device_name, ip_address, country, status, expires_at, last_used_at)
         VALUES ($1, $2, $3, $4, $5, 'APPROVED', NOW() + INTERVAL '30 days', CURRENT_TIMESTAMP)
         RETURNING id`,
        [user.id, newTokenHash, deviceName, clientIp, country]
      );
      await pool.query("UPDATE devops_users SET last_login_at = CURRENT_TIMESTAMP WHERE id = $1", [
        user.id,
      ]);
      issueDeviceCookie(res, newRawToken, isHttps);
      issueSessionCookie(res, user, isHttps);
      await recordAuditLog({
        userId: user.id,
        username: user.username,
        action: "DEVICE_BOOTSTRAP_APPROVED",
        target: `device#${ins.rows[0].id}`,
        details: deviceName,
        clientIp,
      });
      res.json({
        status: "OK",
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          fullName: user.full_name,
          role: user.role,
        },
      });
      return;
    }

    // New unrecognized device: create PENDING device + 6-digit OTP challenge
    const pendingIns = await pool.query<{ id: number }>(
      `INSERT INTO devops_trusted_devices (user_id, device_token_hash, device_name, ip_address, country, status, expires_at)
       VALUES ($1, $2, $3, $4, $5, 'PENDING', NOW() + INTERVAL '30 days')
       RETURNING id`,
      [user.id, newTokenHash, deviceName, clientIp, country]
    );
    const deviceId = pendingIns.rows[0].id;
    issueDeviceCookie(res, newRawToken, isHttps);

    const otpCode = String(crypto.randomInt(100000, 999999));
    const otpHash = hashToken(otpCode);
    await pool.query(
      `INSERT INTO devops_otp_codes (user_id, device_id, otp_hash, expires_at)
       VALUES ($1, $2, $3, NOW() + INTERVAL '10 minutes')`,
      [user.id, deviceId, otpHash]
    );

    let emailSent = false;
    try {
      emailSent = await sendOtpEmail({
        to: user.email,
        username: user.username,
        otpCode,
        deviceName,
        clientIp,
      });
    } catch (mailErr) {
      console.error("[Mail] Failed to send OTP:", mailErr);
    }

    await recordAuditLog({
      userId: user.id,
      username: user.username,
      action: "LOGIN_2FA_CHALLENGE",
      target: `device#${deviceId}`,
      details: `${deviceName} (emailSent=${emailSent})`,
      clientIp,
    });

    res.json({
      status: "CHALLENGE_REQUIRED",
      deviceId,
      deviceName,
      emailSent,
      emailMasked: user.email.replace(/(.{2}).+(@.+)/, "$1***$2"),
      message: emailSent
        ? "A 6-digit verification code has been sent to your email."
        : "New device detected. Ask an Admin to approve this device in Auth & Audit Logs, or configure SMTP for Email OTP.",
    });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

// Verify 6-digit OTP or check if Admin already approved the PENDING device
authRouter.post("/verify-device", async (req, res) => {
  const { deviceId, otpCode } = req.body || {};
  const clientIp = extractClientIp(req);
  const rawCookieDevice = req.cookies?.[DEVICE_COOKIE_NAME];
  const isHttps = req.headers["x-forwarded-proto"] === "https" || req.secure;

  if (!rawCookieDevice || !deviceId) {
    res.status(400).json({ status: "ERROR", message: "Missing device session" });
    return;
  }

  try {
    const tokenHash = hashToken(rawCookieDevice);
    const devRes = await pool.query<{
      id: number;
      user_id: number;
      status: string;
      device_name: string;
      username: string;
      email: string;
      full_name: string;
      role: string;
    }>(
      `SELECT d.id, d.user_id, d.status, d.device_name, u.username, u.email, u.full_name, u.role
       FROM devops_trusted_devices d
       JOIN devops_users u ON u.id = d.user_id
       WHERE d.id = $1 AND d.device_token_hash = $2 LIMIT 1`,
      [Number(deviceId), tokenHash]
    );

    const dev = devRes.rows[0];
    if (!dev) {
      res.status(404).json({ status: "ERROR", message: "Device request not found" });
      return;
    }

    if (dev.status === "REVOKED") {
      res.status(403).json({ status: "ERROR", message: "This device was revoked by an administrator" });
      return;
    }

    // If not yet approved by Admin, verify the 6-digit OTP code
    if (dev.status !== "APPROVED") {
      if (!otpCode) {
        res.status(400).json({
          status: "PENDING",
          message: isEmailOtpConfigured()
            ? "Please enter the 6-digit OTP sent to your email."
            : "Device is still pending Admin approval in /admin.",
        });
        return;
      }

      const otpHash = hashToken(String(otpCode).trim());
      const otpRes = await pool.query<{ id: number }>(
        `SELECT id FROM devops_otp_codes
         WHERE device_id = $1 AND user_id = $2 AND otp_hash = $3 AND used_at IS NULL AND expires_at > NOW()
         ORDER BY id DESC LIMIT 1`,
        [dev.id, dev.user_id, otpHash]
      );

      if (otpRes.rows.length === 0) {
        res.status(400).json({ status: "ERROR", message: "Invalid or expired OTP code" });
        return;
      }

      await pool.query("UPDATE devops_otp_codes SET used_at = CURRENT_TIMESTAMP WHERE id = $1", [
        otpRes.rows[0].id,
      ]);
      await pool.query(
        "UPDATE devops_trusted_devices SET status = 'APPROVED', last_used_at = CURRENT_TIMESTAMP WHERE id = $1",
        [dev.id]
      );
      await recordAuditLog({
        userId: dev.user_id,
        username: dev.username,
        action: "DEVICE_OTP_APPROVED",
        target: `device#${dev.id}`,
        details: dev.device_name,
        clientIp,
      });
    }

    await pool.query("UPDATE devops_users SET last_login_at = CURRENT_TIMESTAMP WHERE id = $1", [
      dev.user_id,
    ]);
    issueSessionCookie(res, { id: dev.user_id, username: dev.username, role: dev.role }, isHttps);

    res.json({
      status: "OK",
      user: {
        id: dev.user_id,
        username: dev.username,
        email: dev.email,
        fullName: dev.full_name,
        role: dev.role,
      },
    });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

// Resend 6-digit OTP for a pending device challenge (60s cooldown)
authRouter.post("/resend-otp", async (req, res) => {
  const { deviceId } = req.body || {};
  const clientIp = extractClientIp(req);
  const rawCookieDevice = req.cookies?.[DEVICE_COOKIE_NAME];

  if (!rawCookieDevice || !deviceId) {
    res.status(400).json({ status: "ERROR", message: "Missing device session" });
    return;
  }

  try {
    const tokenHash = hashToken(rawCookieDevice);
    const devRes = await pool.query<{
      id: number;
      user_id: number;
      device_name: string;
      username: string;
      email: string;
    }>(
      `SELECT d.id, d.user_id, d.device_name, u.username, u.email
       FROM devops_trusted_devices d
       JOIN devops_users u ON u.id = d.user_id
       WHERE d.id = $1 AND d.device_token_hash = $2 LIMIT 1`,
      [Number(deviceId), tokenHash]
    );
    const dev = devRes.rows[0];
    if (!dev) {
      res.status(404).json({ status: "ERROR", message: "Device challenge not found" });
      return;
    }

    const recent = await pool.query(
      "SELECT id FROM devops_otp_codes WHERE device_id = $1 AND created_at > NOW() - INTERVAL '60 seconds' LIMIT 1",
      [dev.id]
    );
    if (recent.rows.length > 0) {
      res.status(429).json({
        status: "RATE_LIMITED",
        message: "Please wait 60 seconds before requesting a new OTP code.",
      });
      return;
    }

    const otpCode = String(crypto.randomInt(100000, 999999));
    const otpHash = hashToken(otpCode);
    await pool.query(
      `INSERT INTO devops_otp_codes (user_id, device_id, otp_hash, expires_at)
       VALUES ($1, $2, $3, NOW() + INTERVAL '10 minutes')`,
      [dev.user_id, dev.id, otpHash]
    );

    const emailSent = await sendOtpEmail({
      to: dev.email,
      username: dev.username,
      otpCode,
      deviceName: dev.device_name,
      clientIp,
    });

    res.json({
      status: "OK",
      emailSent,
      message: emailSent ? "New 6-digit OTP sent to your email." : "SMTP not configured.",
    });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

authRouter.post("/logout", requireAuth, async (req: AuthRequest, res) => {
  res.clearCookie(COOKIE_NAME, { path: "/" });
  if (req.user) {
    await recordAuditLog({
      userId: req.user.id,
      username: req.user.username,
      action: "LOGOUT",
      target: "devops-portal",
      clientIp: extractClientIp(req),
    });
  }
  res.json({ status: "OK" });
});

authRouter.get("/me", requireAuth, (req: AuthRequest, res) => {
  res.json({ status: "OK", user: req.user });
});

authRouter.post("/change-password", requireAuth, async (req: AuthRequest, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword || String(newPassword).length < 6) {
    res.status(400).json({
      status: "ERROR",
      message: "New password must be at least 6 characters",
    });
    return;
  }

  try {
    const userRes = await pool.query<{ password_hash: string }>(
      "SELECT password_hash FROM devops_users WHERE id = $1",
      [req.user!.id]
    );
    const valid = await bcrypt.compare(
      String(currentPassword),
      userRes.rows[0].password_hash
    );
    if (!valid) {
      res.status(400).json({ status: "ERROR", message: "Current password is incorrect" });
      return;
    }

    const newHash = await bcrypt.hash(String(newPassword), 12);
    await pool.query(
      "UPDATE devops_users SET password_hash = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2",
      [newHash, req.user!.id]
    );

    await recordAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      action: "PASSWORD_CHANGED",
      target: req.user!.username,
      clientIp: extractClientIp(req),
    });

    res.json({ status: "OK", message: "Password updated successfully" });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});
