import { Router } from "express";
import bcrypt from "bcryptjs";
import net from "net";
import { pool } from "../db/pool";
import { sendGameAccessApprovedEmail } from "../services/mailService";
import {
  AuthRequest,
  VALID_ROLES,
  extractClientIp,
  getPrimaryRole,
  normalizeRoles,
  recordAuditLog,
  requireAuth,
  requireRole,
} from "../middleware/auth";

export const adminRouter = Router();

adminRouter.use(requireAuth);

adminRouter.get("/users", requireRole(["SUPER_ADMIN", "OPERATOR"]), async (_req, res) => {
  try {
    const { rows } = await pool.query(
      "SELECT id, username, email, full_name, role, roles, is_active, last_login_at, created_at FROM devops_users ORDER BY id ASC"
    );
    res.json({
      status: "OK",
      users: rows.map((u) => ({
        ...u,
        roles: normalizeRoles(u.roles, u.role),
      })),
    });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

adminRouter.post("/users", requireRole(["SUPER_ADMIN"]), async (req: AuthRequest, res) => {
  const { username, email, fullName, password, role, roles } = req.body || {};
  if (!username || !email || !password || String(password).length < 6) {
    res.status(400).json({
      status: "ERROR",
      message: "Username, email, and password (min 6 chars) are required",
    });
    return;
  }

  const rawRoles = Array.isArray(roles) ? roles : role ? [role] : ["VIEWER"];
  const invalidRole = rawRoles.find(
    (r: unknown) => !VALID_ROLES.includes(String(r).trim().toUpperCase() as any)
  );
  if (rawRoles.length === 0 || invalidRole) {
    res.status(400).json({ status: "ERROR", message: "Invalid role selection" });
    return;
  }

  const normalizedRoles = normalizeRoles(rawRoles);
  const primaryRole = getPrimaryRole(normalizedRoles);

  try {
    const hash = await bcrypt.hash(String(password), 12);
    const { rows } = await pool.query(
      `INSERT INTO devops_users (username, email, full_name, password_hash, role, roles)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, username, email, full_name, role, roles, is_active, created_at`,
      [
        String(username).trim(),
        String(email).trim(),
        String(fullName || username).trim(),
        hash,
        primaryRole,
        normalizedRoles,
      ]
    );

    await recordAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      action: "USER_CREATED",
      target: String(username).trim(),
      details: `Roles: ${normalizedRoles.join(", ")}`,
      clientIp: extractClientIp(req),
    });

    res.status(201).json({ status: "OK", user: rows[0] });
  } catch (err: any) {
    res.status(400).json({ status: "ERROR", message: err.message });
  }
});

adminRouter.patch("/users/:id", requireRole(["SUPER_ADMIN"]), async (req: AuthRequest, res) => {
  const targetId = Number(req.params.id);
  const { role, roles, isActive } = req.body || {};

  if (targetId === req.user!.id && isActive === false) {
    res.status(400).json({ status: "ERROR", message: "Cannot disable your own active account" });
    return;
  }

  let nextRoles: string[] | null = null;
  let nextPrimaryRole: string | null = null;
  if (roles !== undefined || role !== undefined) {
    const raw = Array.isArray(roles) ? roles : role ? [role] : [];
    const invalid = raw.find(
      (r: unknown) => !VALID_ROLES.includes(String(r).trim().toUpperCase() as any)
    );
    if (raw.length === 0 || invalid) {
      res.status(400).json({ status: "ERROR", message: "At least one valid role is required" });
      return;
    }
    const normalized = normalizeRoles(raw);
    nextRoles = normalized;
    nextPrimaryRole = getPrimaryRole(normalized);
  }

  try {
    await pool.query(
      `UPDATE devops_users
       SET role = COALESCE($1, role),
           roles = COALESCE($2, roles),
           is_active = COALESCE($3, is_active),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $4`,
      [
        nextPrimaryRole,
        nextRoles,
        typeof isActive === "boolean" ? isActive : null,
        targetId,
      ]
    );

    await recordAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      action: "USER_UPDATED",
      target: `user#${targetId}`,
      details: `roles=${nextRoles ? nextRoles.join(",") : "-"}, isActive=${isActive ?? "-"}`,
      clientIp: extractClientIp(req),
    });

    res.json({ status: "OK" });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

adminRouter.get("/audit-logs", requireRole(["SUPER_ADMIN", "OPERATOR"]), async (req, res) => {
  const limit = Math.min(Number(req.query.limit || 100), 300);
  try {
    const { rows } = await pool.query(
      "SELECT id, username, action, target, details, client_ip, status, created_at FROM devops_audit_logs ORDER BY id DESC LIMIT $1",
      [limit]
    );
    res.json({ status: "OK", logs: rows });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

adminRouter.get("/devices", requireRole(["SUPER_ADMIN", "OPERATOR"]), async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT d.id, d.user_id, u.username, d.device_name, d.ip_address, d.country, d.status, d.expires_at, d.last_used_at, d.created_at
       FROM devops_trusted_devices d
       JOIN devops_users u ON u.id = d.user_id
       ORDER BY d.id DESC
       LIMIT 100`
    );
    res.json({ status: "OK", devices: rows });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

adminRouter.post("/devices/:id/:action", requireRole(["SUPER_ADMIN", "OPERATOR"]), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const { action } = req.params;
  if (!["approve", "revoke"].includes(action)) {
    res.status(400).json({ status: "ERROR", message: "Invalid device action" });
    return;
  }
  const nextStatus = action === "approve" ? "APPROVED" : "REVOKED";
  try {
    await pool.query(
      "UPDATE devops_trusted_devices SET status = $1 WHERE id = $2",
      [nextStatus, id]
    );
    await recordAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      action: `DEVICE_${nextStatus}`,
      target: `device#${id}`,
      clientIp: extractClientIp(req),
    });
    res.json({ status: "OK", message: `Device #${id} ${nextStatus}` });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

// Caller's current IP helper
adminRouter.get("/my-ip", requireRole(["SUPER_ADMIN", "OPERATOR"]), (req, res) => {
  res.json({ status: "OK", ip: extractClientIp(req) });
});

// Allowed IPs Management (for Strict Game Gate)
adminRouter.get("/allowed-ips", requireRole(["SUPER_ADMIN", "OPERATOR"]), async (_req, res) => {
  try {
    const { rows } = await pool.query(
      "SELECT id, ip_address, label, is_active, created_by, created_at FROM devops_allowed_ips ORDER BY id DESC"
    );
    res.json({ status: "OK", ips: rows });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

adminRouter.post("/allowed-ips", requireRole(["SUPER_ADMIN", "OPERATOR"]), async (req: AuthRequest, res) => {
  const ipAddress = String(req.body?.ipAddress || "").trim();
  const label = String(req.body?.label || "Approved IP").trim();
  if (!ipAddress) {
    res.status(400).json({ status: "ERROR", message: "ipAddress is required" });
    return;
  }
  try {
    const { rows } = await pool.query(
      `INSERT INTO devops_allowed_ips (ip_address, label, created_by)
       VALUES ($1, $2, $3)
       ON CONFLICT (ip_address) DO UPDATE SET is_active = TRUE, label = EXCLUDED.label
       RETURNING *`,
      [ipAddress, label, req.user!.username]
    );
    await recordAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      action: "ALLOWED_IP_ADDED",
      target: ipAddress,
      details: label,
      clientIp: extractClientIp(req),
    });
    res.status(201).json({ status: "OK", ip: rows[0] });
  } catch (err: any) {
    res.status(400).json({ status: "ERROR", message: err.message });
  }
});

adminRouter.delete("/allowed-ips/:id", requireRole(["SUPER_ADMIN", "OPERATOR"]), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  try {
    const { rows } = await pool.query(
      "DELETE FROM devops_allowed_ips WHERE id = $1 RETURNING ip_address",
      [id]
    );
    if (rows.length > 0) {
      await recordAuditLog({
        userId: req.user!.id,
        username: req.user!.username,
        action: "ALLOWED_IP_REMOVED",
        target: rows[0].ip_address,
        clientIp: extractClientIp(req),
      });
    }
    res.json({ status: "OK" });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

// Game Tester Email Whitelist Management
adminRouter.get("/game-whitelist", requireRole(["SUPER_ADMIN", "OPERATOR"]), async (_req, res) => {
  try {
    const { rows } = await pool.query(
      "SELECT id, email, note, is_active, created_at FROM devops_game_whitelist ORDER BY id DESC"
    );
    res.json({ status: "OK", emails: rows });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

adminRouter.post("/game-whitelist", requireRole(["SUPER_ADMIN", "OPERATOR"]), async (req: AuthRequest, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const note = String(req.body?.note || "").trim();
  if (!email || !email.includes("@")) {
    res.status(400).json({ status: "ERROR", message: "Valid email is required" });
    return;
  }
  try {
    const { rows } = await pool.query(
      `INSERT INTO devops_game_whitelist (email, note)
       VALUES ($1, $2)
       ON CONFLICT (email) DO UPDATE SET is_active = TRUE, note = EXCLUDED.note
       RETURNING *`,
      [email, note]
    );
    await recordAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      action: "GAME_EMAIL_ADDED",
      target: email,
      details: note,
      clientIp: extractClientIp(req),
    });
    res.status(201).json({ status: "OK", item: rows[0] });
  } catch (err: any) {
    res.status(400).json({ status: "ERROR", message: err.message });
  }
});

adminRouter.delete("/game-whitelist/:id", requireRole(["SUPER_ADMIN", "OPERATOR"]), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  try {
    const { rows } = await pool.query(
      "DELETE FROM devops_game_whitelist WHERE id = $1 RETURNING email",
      [id]
    );
    if (rows.length > 0) {
      await recordAuditLog({
        userId: req.user!.id,
        username: req.user!.username,
        action: "GAME_EMAIL_REMOVED",
        target: rows[0].email,
        clientIp: extractClientIp(req),
      });
    }
    res.json({ status: "OK" });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

function getIpv6Prefix64(ip: string): string | null {
  if (!net.isIPv6(ip)) return null;
  const parts = ip.split(":");
  if (parts.length < 4) return null;
  const prefixParts = parts.slice(0, 4).filter(Boolean);
  if (prefixParts.length < 3) return null;
  return `${parts.slice(0, 4).join(":")}:`;
}

// Game Tester Access Requests Queue
adminRouter.get("/game-requests", requireRole(["SUPER_ADMIN", "OPERATOR"]), async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, email, tester_name, note, client_ip, ipv4, ipv6, user_agent, status, reviewed_by, reviewed_at, created_at
       FROM devops_game_access_requests
       ORDER BY CASE WHEN status = 'PENDING' THEN 0 ELSE 1 END, id DESC
       LIMIT 100`
    );
    res.json({ status: "OK", requests: rows });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

adminRouter.post("/game-requests/:id/approve", requireRole(["SUPER_ADMIN", "OPERATOR"]), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const includeIpv6Prefix = Boolean(req.body?.includeIpv6Prefix);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const reqRes = await client.query<{
      id: number;
      email: string;
      tester_name: string;
      note: string;
      client_ip: string;
      ipv4: string;
      ipv6: string;
      status: string;
    }>("SELECT * FROM devops_game_access_requests WHERE id = $1 FOR UPDATE", [id]);

    const row = reqRes.rows[0];
    if (!row) {
      await client.query("ROLLBACK");
      res.status(404).json({ status: "ERROR", message: "Request not found" });
      return;
    }

    await client.query(
      `UPDATE devops_game_access_requests
       SET status = 'APPROVED', reviewed_by = $1, reviewed_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [req.user!.username, id]
    );

    const emailNote = row.tester_name
      ? `${row.tester_name}${row.note ? ` - ${row.note}` : ""}`
      : row.note || "Self-registered tester";

    await client.query(
      `INSERT INTO devops_game_whitelist (email, note, is_active)
       VALUES ($1, $2, TRUE)
       ON CONFLICT (email) DO UPDATE SET is_active = TRUE, note = EXCLUDED.note`,
      [row.email, emailNote.slice(0, 160)]
    );

    const ipSet = new Set<string>();
    for (const candidate of [row.client_ip, row.ipv4, row.ipv6]) {
      const cleaned = String(candidate || "").trim();
      if (cleaned && cleaned !== "unknown") {
        ipSet.add(cleaned);
        if (includeIpv6Prefix && net.isIPv6(cleaned)) {
          const prefix = getIpv6Prefix64(cleaned);
          if (prefix) ipSet.add(prefix);
        }
      }
    }

    const approvedIps = Array.from(ipSet);
    const label = `Tester: ${row.tester_name || row.email}`.slice(0, 120);
    for (const ip of approvedIps) {
      await client.query(
        `INSERT INTO devops_allowed_ips (ip_address, label, is_active, created_by)
         VALUES ($1, $2, TRUE, $3)
         ON CONFLICT (ip_address) DO UPDATE SET is_active = TRUE, label = EXCLUDED.label`,
        [ip, label, req.user!.username]
      );
    }

    await client.query("COMMIT");

    await recordAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      action: "TESTER_REQUEST_APPROVED",
      target: row.email,
      details: `IPs=${approvedIps.join(", ")}`,
      clientIp: extractClientIp(req),
    });

    sendGameAccessApprovedEmail({
      to: row.email,
      testerName: row.tester_name,
      approvedIps,
    }).catch((err) => console.error("[Mail] Tester approval notify error:", err));

    res.json({ status: "OK", approvedIps });
  } catch (err: any) {
    await client.query("ROLLBACK").catch(() => {});
    res.status(500).json({ status: "ERROR", message: err.message });
  } finally {
    client.release();
  }
});

adminRouter.post("/game-requests/:id/reject", requireRole(["SUPER_ADMIN", "OPERATOR"]), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  try {
    const { rows } = await pool.query<{ email: string }>(
      `UPDATE devops_game_access_requests
       SET status = 'REJECTED', reviewed_by = $1, reviewed_at = CURRENT_TIMESTAMP
       WHERE id = $2
       RETURNING email`,
      [req.user!.username, id]
    );
    if (rows.length === 0) {
      res.status(404).json({ status: "ERROR", message: "Request not found" });
      return;
    }

    await recordAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      action: "TESTER_REQUEST_REJECTED",
      target: rows[0].email,
      clientIp: extractClientIp(req),
    });

    res.json({ status: "OK" });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});
