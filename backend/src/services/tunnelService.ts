import fs from "fs";
import { demuxDockerLogs, dockerRequest } from "./dockerService";

const TUNNEL_CONFIG_PATH =
  process.env.TUNNEL_CONFIG_PATH || "/tunnel-config/config.yml";

export async function getTunnelStatus() {
  let configRaw = "";
  const routes: Array<{ hostname: string; service: string }> = [];

  try {
    configRaw = fs.readFileSync(TUNNEL_CONFIG_PATH, "utf8");
    const lines = configRaw.split(/\r?\n/);
    let currentHost: string | null = null;
    for (const line of lines) {
      const hMatch = line.match(/^\s*-\s*hostname:\s*(\S+)/);
      if (hMatch) currentHost = hMatch[1];
      const sMatch = line.match(/^\s*service:\s*(\S+)/);
      if (sMatch && currentHost) {
        routes.push({ hostname: currentHost, service: sMatch[1] });
        currentHost = null;
      }
    }
  } catch (err: any) {
    configRaw = `# Unable to read ${TUNNEL_CONFIG_PATH}: ${err.message}`;
  }

  const connections: Array<{
    connIndex: number;
    connectionId: string;
    edgeIp: string;
    datacenter: string;
    protocol: string;
  }> = [];

  try {
    const { buffer } = await dockerRequest(
      "GET",
      "/containers/didicrew-cloudflared/logs?stdout=1&stderr=1&tail=100",
      true
    );
    const lines = demuxDockerLogs(buffer || Buffer.alloc(0));
    for (const l of lines) {
      const m = l.match(
        /Registered tunnel connection connIndex=(\d+) connection=([^\s]+) .*ip=([^\s]+) location=([^\s]+) protocol=([^\s]+)/
      );
      if (m) {
        connections[Number(m[1])] = {
          connIndex: Number(m[1]),
          connectionId: m[2],
          edgeIp: m[3],
          datacenter: m[4],
          protocol: m[5],
        };
      }
    }
  } catch {
    // Ignore
  }

  return {
    name: "didicrew-tunnel",
    id: "89bafadd-b4fe-4983-ae64-34fbb794c06d",
    routes,
    configRaw,
    connections: connections.filter(Boolean),
  };
}
