"use client";

import React, { useEffect } from "react";
import { ExternalLink } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useDevOpsStore } from "@/store/useDevOpsStore";

export default function TunnelPage() {
  const tunnel = useDevOpsStore((s) => s.tunnel);
  const loading = useDevOpsStore((s) => s.loading.health);
  const fetchHealthAndTunnel = useDevOpsStore((s) => s.fetchHealthAndTunnel);

  useEffect(() => {
    fetchHealthAndTunnel(false);
  }, [fetchHealthAndTunnel]);

  return (
    <AppShell
      title="Cloudflare Tunnel &amp; Subdomains"
      subtitle="Locally-managed CLI tunnel routing (didicrew-tunnel) &amp; QUIC edge links"
      onRefresh={() => fetchHealthAndTunnel(true)}
      refreshing={Boolean(loading)}
    >
      <div className="mb-6 grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5">
          <h2 className="mb-3 text-sm font-semibold text-white">
            Ingress Subdomain Routes
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[460px] text-left text-xs">
              <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                <tr>
                  <th className="py-2 pr-3">Public Hostname</th>
                  <th className="py-2 pr-3">Internal Service Target</th>
                  <th className="py-2 text-right">Link</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {(tunnel?.routes || []).map((r: any) => (
                  <tr key={r.hostname}>
                    <td className="py-2.5 pr-3 font-mono text-cyan-300">
                      https://{r.hostname}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-slate-300">
                      {r.service}
                    </td>
                    <td className="py-2.5 text-right">
                      <a
                        href={`https://${r.hostname}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-blue-400 hover:underline"
                      >
                        <span>Visit</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5">
          <h2 className="mb-3 text-sm font-semibold text-white">
            Active QUIC Edge Connections
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[460px] text-left text-xs">
              <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                <tr>
                  <th className="py-2 pr-3">Index</th>
                  <th className="py-2 pr-3">Data Center</th>
                  <th className="py-2 pr-3">Edge IP</th>
                  <th className="py-2">Protocol</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {(tunnel?.connections || []).map((c: any) => (
                  <tr key={c.connIndex}>
                    <td className="py-2.5 pr-3 font-mono text-white">
                      #{c.connIndex}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] text-emerald-400">
                        {c.datacenter}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-slate-300">
                      {c.edgeIp}
                    </td>
                    <td className="py-2.5 font-mono text-blue-400">
                      {c.protocol.toUpperCase()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5">
        <h2 className="mb-3 text-sm font-semibold text-white">
          Live Configuration (D:\Didicrew\cloudflare-tunnel\config\config.yml)
        </h2>
        <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-[#050811] p-4 font-mono text-xs text-slate-300">
          {tunnel?.configRaw || "Loading config.yml..."}
        </pre>
      </div>
    </AppShell>
  );
}
