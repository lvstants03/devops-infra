import { Router } from "express";
import { pool } from "../db/pool";
import {
  AuthRequest,
  extractClientIp,
  recordAuditLog,
  requireAuth,
  requireRole,
} from "../middleware/auth";
import {
  dockerRequest,
  getContainerLogs,
  listContainers,
} from "../services/dockerService";
import { analyzeDomainTraffic } from "../services/trafficService";
import { getTunnelStatus } from "../services/tunnelService";
import { checkAllEndpoints } from "../services/healthMonitor";

export const opsRouter = Router();

opsRouter.use(requireAuth);

opsRouter.get("/containers", async (_req, res) => {
  try {
    const containers = await listContainers();
    res.json({ status: "OK", containers });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

opsRouter.post(
  "/containers/:name/:action",
  requireRole(["SUPER_ADMIN", "OPERATOR"]),
  async (req: AuthRequest, res) => {
    const { name, action } = req.params;
    const clientIp = extractClientIp(req);

    if (!["restart", "start", "stop"].includes(action)) {
      res.status(400).json({ status: "ERROR", message: "Invalid container action" });
      return;
    }

    const protectedNames = [
      "didicrew-cloudflared",
      "didicrew-devops-portal",
      "didicrew-devops-backend",
      "oneerp-application-db-1",
      "videocrew-db",
    ];
    if (action === "stop" && (name.includes("-db") || protectedNames.includes(name))) {
      await recordAuditLog({
        userId: req.user!.id,
        username: req.user!.username,
        action: `CONTAINER_${action.toUpperCase()}`,
        target: name,
        details: "Blocked by safety lock",
        clientIp,
        status: "DENIED",
      });
      res.status(403).json({
        status: "ERROR",
        message: `Safety lock: stopping '${name}' is prohibited from remote console`,
      });
      return;
    }

    try {
      await dockerRequest("POST", `/containers/${encodeURIComponent(name)}/${action}`);
      await recordAuditLog({
        userId: req.user!.id,
        username: req.user!.username,
        action: `CONTAINER_${action.toUpperCase()}`,
        target: name,
        clientIp,
        status: "SUCCESS",
      });
      res.json({ status: "OK", message: `Executed '${action}' on ${name}` });
    } catch (err: any) {
      res.status(500).json({ status: "ERROR", message: err.message });
    }
  }
);

opsRouter.get("/logs/:name", async (req, res) => {
  const { name } = req.params;
  const tail = Number(req.query.tail || 250);
  const level = String(req.query.level || "ALL");
  const filter = String(req.query.filter || "");

  try {
    const lines = await getContainerLogs(name, tail, level, filter);
    res.json({ status: "OK", container: name, count: lines.length, lines });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

opsRouter.get("/traffic", requireRole(["SUPER_ADMIN", "OPERATOR"]), async (_req, res) => {
  try {
    const traffic = await analyzeDomainTraffic();
    res.json({ status: "OK", ...traffic });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

opsRouter.get("/health-overview", async (_req, res) => {
  try {
    const [endpoints, tunnel, historyRes] = await Promise.all([
      checkAllEndpoints(false),
      getTunnelStatus(),
      pool.query(
        `SELECT s.endpoint_id, e.subdomain, s.is_online, s.http_status, s.latency_ms, s.checked_at
         FROM devops_health_snapshots s
         JOIN devops_monitored_endpoints e ON e.id = s.endpoint_id
         ORDER BY s.checked_at DESC
         LIMIT 100`
      ),
    ]);

    res.json({
      status: "OK",
      endpoints,
      tunnel,
      history: historyRes.rows,
    });
  } catch (err: any) {
    res.status(500).json({ status: "ERROR", message: err.message });
  }
});

opsRouter.post(
  "/proxy-test",
  requireRole(["SUPER_ADMIN", "OPERATOR"]),
  async (req: AuthRequest, res) => {
    const { method = "GET", url, body } = req.body || {};
    if (!url) {
      res.status(400).json({ status: "ERROR", message: "Target URL is required" });
      return;
    }

    const start = Date.now();
    try {
      const opts: RequestInit = {
        method,
        headers: { "Content-Type": "application/json", Accept: "application/json" },
      };
      if (["POST", "PUT", "PATCH"].includes(String(method).toUpperCase()) && body) {
        opts.body = typeof body === "string" ? body : JSON.stringify(body);
      }
      const r = await fetch(url, opts);
      const latencyMs = Date.now() - start;
      const text = await r.text();
      let parsed: unknown = text;
      try {
        parsed = JSON.parse(text);
      } catch {
        // Keep raw text
      }
      res.json({ status: "OK", httpStatus: r.status, latencyMs, response: parsed });
    } catch (err: any) {
      res.json({
        status: "ERROR",
        httpStatus: 0,
        latencyMs: Date.now() - start,
        message: err.message,
      });
    }
  }
);
