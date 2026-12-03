import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { pool } from "../db/pool";

export const JWT_SECRET =
  process.env.JWT_SECRET || "didicrew-devops-jwt-secret-change-in-prod-2026";
export const COOKIE_NAME = "devops_session";

export type UserRole = "SUPER_ADMIN" | "OPERATOR" | "DEVELOPER" | "VIEWER";

export const VALID_ROLES: UserRole[] = [
  "SUPER_ADMIN",
  "OPERATOR",
  "DEVELOPER",
  "VIEWER",
];

const ROLE_PRIORITY: UserRole[] = [
  "SUPER_ADMIN",
  "OPERATOR",
  "DEVELOPER",
  "VIEWER",
];

export function normalizeRoles(input: unknown, fallback?: string): UserRole[] {
  const arr = Array.isArray(input)
    ? input
    : typeof input === "string" && input.trim()
    ? [input.trim()]
    : [];
  const valid = Array.from(
    new Set(
      arr
        .map((r) => String(r).trim().toUpperCase())
        .filter((r): r is UserRole => VALID_ROLES.includes(r as UserRole))
    )
  );
  if (valid.length > 0) return valid;
  if (fallback && VALID_ROLES.includes(fallback as UserRole)) {
    return [fallback as UserRole];
  }
  return ["VIEWER"];
}

export function getPrimaryRole(roles: UserRole[]): UserRole {
  for (const r of ROLE_PRIORITY) {
    if (roles.includes(r)) return r;
  }
  return "VIEWER";
}

export interface AuthUser {
  id: number;
  username: string;
  email: string;
  fullName: string;
  role: UserRole;
  roles: UserRole[];
}

export interface AuthRequest extends Request {
  user?: AuthUser;
}

export function extractClientIp(req: Request): string {
  const cfIp = req.headers["cf-connecting-ip"];
  if (typeof cfIp === "string" && cfIp.trim()) return cfIp.trim();
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.trim()) {
    return xff.split(",")[0].trim();
  }
  return (req.socket.remoteAddress || "unknown").replace("::ffff:", "");
}

export async function recordAuditLog(params: {
  userId: number | null;
  username: string;
  action: string;
  target: string;
  details?: string;
  clientIp?: string;
  status?: "SUCCESS" | "FAILED" | "DENIED";
}): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO devops_audit_logs (user_id, username, action, target, details, client_ip, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        params.userId,
        params.username,
        params.action,
        params.target,
        params.details || null,
        params.clientIp || null,
        params.status || "SUCCESS",
      ]
    );
  } catch (err) {
    console.error("[AuditLog] Write error:", err);
  }
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const cookieToken = req.cookies?.[COOKIE_NAME];
    const bearerHeader = req.headers.authorization;
    const token =
      cookieToken ||
      (bearerHeader && bearerHeader.startsWith("Bearer ")
        ? bearerHeader.slice(7)
        : "");

    if (!token) {
      res.status(401).json({ status: "UNAUTHORIZED", message: "Authentication required" });
      return;
    }

    const decoded = jwt.verify(token, JWT_SECRET) as unknown as { sub: number };
    const userRes = await pool.query<{
      id: number;
      username: string;
      email: string;
      full_name: string;
      role: UserRole;
      roles: string[] | null;
      is_active: boolean;
    }>(
      "SELECT id, username, email, full_name, role, roles, is_active FROM devops_users WHERE id = $1",
      [decoded.sub]
    );

    const row = userRes.rows[0];
    if (!row || !row.is_active) {
      res.status(401).json({ status: "UNAUTHORIZED", message: "Account disabled or not found" });
      return;
    }

    const roles = normalizeRoles(row.roles, row.role);
    req.user = {
      id: row.id,
      username: row.username,
      email: row.email,
      fullName: row.full_name,
      role: getPrimaryRole(roles),
      roles,
    };
    next();
  } catch {
    res.status(401).json({ status: "UNAUTHORIZED", message: "Invalid or expired session" });
  }
}

export function requireRole(allowedRoles: UserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const userRoles = req.user?.roles || (req.user?.role ? [req.user.role] : []);
    if (!req.user || !userRoles.some((r) => allowedRoles.includes(r))) {
      res.status(403).json({
        status: "FORBIDDEN",
        message: "Insufficient permissions for this operation",
      });
      return;
    }
    next();
  };
}
