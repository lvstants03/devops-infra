import { pool } from "../db/pool";

export interface EndpointCheckResult {
  id: number;
  name: string;
  subdomain: string;
  docsUrl: string;
  internalUrl: string;
  online: boolean;
  httpStatus: number;
  latencyMs: number;
  error?: string;
}

export async function checkAllEndpoints(
  saveSnapshot = false
): Promise<EndpointCheckResult[]> {
  const { rows } = await pool.query<{
    id: number;
    name: string;
    subdomain: string;
    docs_url: string;
    internal_url: string;
  }>(
    "SELECT id, name, subdomain, docs_url, internal_url FROM devops_monitored_endpoints WHERE is_active = TRUE ORDER BY id ASC"
  );

  const results = await Promise.all(
    rows.map(async (ep) => {
      const start = Date.now();
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4000);
        const r = await fetch(ep.internal_url, { signal: controller.signal });
        clearTimeout(timer);
        const latencyMs = Date.now() - start;
        const online = r.status < 500;

        if (saveSnapshot) {
          await pool.query(
            `INSERT INTO devops_health_snapshots (endpoint_id, is_online, http_status, latency_ms)
             VALUES ($1, $2, $3, $4)`,
            [ep.id, online, r.status, latencyMs]
          );
        }

        return {
          id: ep.id,
          name: ep.name,
          subdomain: ep.subdomain,
          docsUrl: ep.docs_url,
          internalUrl: ep.internal_url,
          online,
          httpStatus: r.status,
          latencyMs,
        };
      } catch (err: any) {
        const latencyMs = Date.now() - start;
        if (saveSnapshot) {
          await pool.query(
            `INSERT INTO devops_health_snapshots (endpoint_id, is_online, http_status, latency_ms)
             VALUES ($1, FALSE, 0, $2)`,
            [ep.id, latencyMs]
          );
        }
        return {
          id: ep.id,
          name: ep.name,
          subdomain: ep.subdomain,
          docsUrl: ep.docs_url,
          internalUrl: ep.internal_url,
          online: false,
          httpStatus: 0,
          latencyMs,
          error: err.message,
        };
      }
    })
  );

  return results;
}

export function startHealthMonitorJob(): void {
  // Initial check 5s after startup, then every 60s
  setTimeout(() => {
    checkAllEndpoints(true).catch(() => {});
  }, 5000);

  setInterval(() => {
    checkAllEndpoints(true).catch(() => {});
  }, 60000);
}
