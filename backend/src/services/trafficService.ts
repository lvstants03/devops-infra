import { demuxDockerLogs, dockerRequest } from "./dockerService";

export interface TrafficEvent {
  timestamp: string;
  subdomain: string;
  service: string;
  ip: string;
  country: string;
  method: string;
  uri: string;
  status: number;
  userAgent: string;
  userId: string;
}

export async function analyzeDomainTraffic() {
  const targetContainers = [
    { name: "elevator-api-server", subdomain: "elevator-api.didinova.com" },
    { name: "elevator-logic-server", subdomain: "elevator-logic.didinova.com" },
    { name: "videocrew-app", subdomain: "video.didinova.com" },
    { name: "oneerp-frontend-1", subdomain: "oneerp.didinova.com" },
    { name: "oneerp-backend-1", subdomain: "erp.didinova.com" },
  ];

  const events: TrafficEvent[] = [];

  for (const target of targetContainers) {
    try {
      const { buffer } = await dockerRequest(
        "GET",
        `/containers/${target.name}/logs?stdout=1&stderr=1&timestamps=1&tail=300`,
        true
      );
      const lines = demuxDockerLogs(buffer || Buffer.alloc(0));

      for (const rawLine of lines) {
        const tsMatch = rawLine.match(/^(\d{4}-\d{2}-\d{2}T[\d:.]+Z)\s+(.*)$/);
        const timestamp = tsMatch ? tsMatch[1] : new Date().toISOString();
        const line = tsMatch ? tsMatch[2] : rawLine;

        if (line.includes("[CF_ACCESS]")) {
          const ip = (line.match(/ip=([^\s]+)/) || [])[1] || "-";
          const country = (line.match(/country=([^\s]+)/) || [])[1] || "-";
          const remote = (line.match(/remote=([^\s]+)/) || [])[1] || "-";
          const method = (line.match(/method=([^\s]+)/) || [])[1] || "GET";
          const uri = (line.match(/uri="([^"]*)"/) || [])[1] || "/";
          const status = Number((line.match(/status=(\d+)/) || [])[1] || 200);
          const ua = (line.match(/ua="([^"]*)"/) || [])[1] || "-";
          const userMatch = uri.match(/user_id=([^&]+)/);

          if (remote === "127.0.0.1" && uri === "/api/health") continue;

          events.push({
            timestamp,
            subdomain: target.subdomain,
            service: target.name,
            ip: ip !== "-" ? ip : remote,
            country: country !== "-" ? country : ip !== "-" ? "CF" : "INTERNAL",
            method,
            uri,
            status,
            userAgent: ua,
            userId: userMatch ? decodeURIComponent(userMatch[1]) : "-",
          });
          continue;
        }

        const nginxOrApacheMatch = line.match(
          /^(\S+) \S+ \S+ \[[^\]]+\] "(GET|POST|PUT|DELETE|OPTIONS|HEAD|PATCH) ([^"\s]+)[^"]*" (\d{3}) \S+ "[^"]*" "([^"]*)"/
        );
        if (nginxOrApacheMatch) {
          const [, remoteIp, method, uri, statusStr, ua] = nginxOrApacheMatch;
          if (remoteIp === "127.0.0.1" && (uri === "/api/health" || uri === "/healthz")) {
            continue;
          }
          const userMatch = uri.match(/user_id=([^&]+)/);
          events.push({
            timestamp,
            subdomain: target.subdomain,
            service: target.name,
            ip: remoteIp,
            country: remoteIp.startsWith("172.") ? "CF-TUNNEL" : "LOCAL",
            method,
            uri,
            status: Number(statusStr),
            userAgent: ua,
            userId: userMatch ? decodeURIComponent(userMatch[1]) : "-",
          });
          continue;
        }

        const uvicornMatch = line.match(
          /INFO:\s+(\S+):\d+ - "(GET|POST|PUT|DELETE|OPTIONS|PATCH) ([^"\s]+)[^"]*" (\d{3})/
        );
        if (uvicornMatch) {
          const [, clientIp, method, uri, statusStr] = uvicornMatch;
          if (clientIp === "127.0.0.1" && uri.includes("health")) continue;
          events.push({
            timestamp,
            subdomain: target.subdomain,
            service: target.name,
            ip: clientIp,
            country: clientIp.startsWith("172.") ? "CF-TUNNEL" : "LOCAL",
            method,
            uri,
            status: Number(statusStr),
            userAgent: "HTTP Client",
            userId: "-",
          });
          continue;
        }

        if (line.includes("[GameServer RPC]")) {
          events.push({
            timestamp,
            subdomain: target.subdomain,
            service: target.name,
            ip: "elevator-api-server",
            country: "DOCKER-RPC",
            method: "POST",
            uri: line.replace("[GameServer RPC]", "").trim(),
            status: 200,
            userAgent: "Internal PHP cURL RPC",
            userId: "-",
          });
        }
      }
    } catch {
      // Container might not be running
    }
  }

  events.sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1));

  const ipStatsMap: Record<
    string,
    {
      ip: string;
      country: string;
      count: number;
      lastSeen: string;
      subdomains: Set<string>;
      userAgent: string;
    }
  > = {};
  const subdomainStatsMap: Record<string, number> = {};
  let status2xx = 0;
  let status4xx = 0;
  let status5xx = 0;

  for (const ev of events) {
    if (ev.status >= 200 && ev.status < 400) status2xx++;
    else if (ev.status >= 400 && ev.status < 500) status4xx++;
    else if (ev.status >= 500) status5xx++;

    if (!ipStatsMap[ev.ip]) {
      ipStatsMap[ev.ip] = {
        ip: ev.ip,
        country: ev.country,
        count: 0,
        lastSeen: ev.timestamp,
        subdomains: new Set(),
        userAgent: ev.userAgent,
      };
    }
    ipStatsMap[ev.ip].count++;
    ipStatsMap[ev.ip].subdomains.add(ev.subdomain);
    subdomainStatsMap[ev.subdomain] = (subdomainStatsMap[ev.subdomain] || 0) + 1;
  }

  const topVisitors = Object.values(ipStatsMap)
    .map((item) => ({ ...item, subdomains: Array.from(item.subdomains) }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 20);

  return {
    summary: {
      totalCaptured: events.length,
      uniqueIps: Object.keys(ipStatsMap).length,
      status2xx,
      status4xx,
      status5xx,
      bySubdomain: subdomainStatsMap,
    },
    topVisitors,
    recentRequests: events.slice(0, 200),
  };
}
