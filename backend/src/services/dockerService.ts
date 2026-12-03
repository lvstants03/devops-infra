import http from "http";

export interface DockerContainerInfo {
  id: string;
  name: string;
  image: string;
  project: string;
  workDir: string;
  state: string;
  status: string;
  ports: string[];
  networks: string[];
  cpuPercent: number;
  memUsageMB: number;
  memLimitMB: number;
  isDatabase: boolean;
  isProtected: boolean;
}

export function dockerRequest(
  method: string,
  endpoint: string,
  isRawBuffer = false
): Promise<{ statusCode: number; data?: any; buffer?: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        socketPath: "/var/run/docker.sock",
        path: endpoint,
        method,
        headers: { "Content-Type": "application/json" },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const buffer = Buffer.concat(chunks);
          const statusCode = res.statusCode || 500;
          if (isRawBuffer) {
            return resolve({ statusCode, buffer });
          }
          const text = buffer.toString("utf8");
          try {
            resolve({ statusCode, data: text ? JSON.parse(text) : {} });
          } catch {
            resolve({ statusCode, data: text });
          }
        });
      }
    );
    req.on("error", (err) => reject(err));
    req.setTimeout(8000, () => {
      req.destroy(new Error("Docker socket timeout"));
    });
    req.end();
  });
}

export function demuxDockerLogs(buffer: Buffer): string[] {
  const lines: string[] = [];
  let offset = 0;
  while (offset + 8 <= buffer.length) {
    const streamType = buffer[offset];
    if (streamType > 2) {
      return buffer.toString("utf8").split(/\r?\n/).filter(Boolean);
    }
    const frameSize = buffer.readUInt32BE(offset + 4);
    offset += 8;
    if (offset + frameSize > buffer.length) break;
    const chunk = buffer.slice(offset, offset + frameSize).toString("utf8");
    chunk
      .split(/\r?\n/)
      .filter(Boolean)
      .forEach((l) => lines.push(l));
    offset += frameSize;
  }
  if (lines.length === 0 && buffer.length > 0) {
    return buffer.toString("utf8").split(/\r?\n/).filter(Boolean);
  }
  return lines;
}

export async function listContainers(): Promise<DockerContainerInfo[]> {
  const { data: containers } = await dockerRequest("GET", "/containers/json?all=1");
  const list = Array.isArray(containers) ? containers : [];

  return Promise.all(
    list.map(async (c: any) => {
      const name = ((c.Names && c.Names[0]) || "").replace(/^\//, "");
      const project =
        (c.Labels && c.Labels["com.docker.compose.project"]) || "standalone";
      const workDir =
        (c.Labels && c.Labels["com.docker.compose.project.working_dir"]) || "-";
      const networks =
        c.NetworkSettings && c.NetworkSettings.Networks
          ? Object.keys(c.NetworkSettings.Networks)
          : [];
      const ports: string[] = (c.Ports || [])
        .map((p: any) =>
          p.PublicPort
            ? `${p.PublicPort}->${p.PrivatePort}/${p.Type}`
            : `${p.PrivatePort}/${p.Type}`
        )
        .filter((v: string, i: number, a: string[]) => a.indexOf(v) === i);

      let cpuPercent = 0;
      let memUsageMB = 0;
      let memLimitMB = 0;

      if (c.State === "running") {
        try {
          const { data: st } = await dockerRequest(
            "GET",
            `/containers/${c.Id}/stats?stream=false`
          );
          if (st && st.cpu_stats && st.precpu_stats) {
            const cpuDelta =
              (st.cpu_stats.cpu_usage?.total_usage || 0) -
              (st.precpu_stats.cpu_usage?.total_usage || 0);
            const sysDelta =
              (st.cpu_stats.system_cpu_usage || 0) -
              (st.precpu_stats.system_cpu_usage || 0);
            const onlineCpus = st.cpu_stats.online_cpus || 1;
            if (sysDelta > 0 && cpuDelta > 0) {
              cpuPercent = Number(
                ((cpuDelta / sysDelta) * onlineCpus * 100).toFixed(2)
              );
            }
          }
          if (st && st.memory_stats) {
            const used =
              (st.memory_stats.usage || 0) -
              (st.memory_stats.stats?.cache || 0);
            memUsageMB = Number((Math.max(0, used) / (1024 * 1024)).toFixed(1));
            memLimitMB = Number(
              ((st.memory_stats.limit || 0) / (1024 * 1024)).toFixed(0)
            );
          }
        } catch {
          // Ignore transient stats failure
        }
      }

      const isDatabase = name.includes("-db") || String(c.Image).includes("postgres");
      const isProtected =
        isDatabase ||
        name === "didicrew-cloudflared" ||
        name === "didicrew-devops-portal" ||
        name === "didicrew-devops-backend";

      return {
        id: String(c.Id).substring(0, 12),
        name,
        image: c.Image,
        project,
        workDir,
        state: c.State,
        status: c.Status,
        ports,
        networks,
        cpuPercent,
        memUsageMB,
        memLimitMB,
        isDatabase,
        isProtected,
      };
    })
  );
}

export async function getContainerLogs(
  name: string,
  tail = 200,
  level = "ALL",
  filter = ""
): Promise<string[]> {
  const safeTail = Math.min(Math.max(1, tail), 1500);
  const { buffer } = await dockerRequest(
    "GET",
    `/containers/${encodeURIComponent(name)}/logs?stdout=1&stderr=1&timestamps=1&tail=${safeTail}`,
    true
  );
  let lines = demuxDockerLogs(buffer || Buffer.alloc(0));

  const upperLevel = level.toUpperCase();
  if (upperLevel === "ERROR") {
    lines = lines.filter((l) =>
      /error|err|exception|fatal|" 5\d\d |status=5\d\d/i.test(l)
    );
  } else if (upperLevel === "WARN") {
    lines = lines.filter((l) =>
      /warn|wrn|" 4\d\d |status=4\d\d/i.test(l)
    );
  } else if (upperLevel === "HTTP") {
    lines = lines.filter((l) =>
      /GET |POST |PUT |DELETE |\[CF_ACCESS\]|HTTP\/1\./i.test(l)
    );
  }

  if (filter) {
    const q = filter.toLowerCase();
    lines = lines.filter((l) => l.toLowerCase().includes(q));
  }

  return lines;
}
