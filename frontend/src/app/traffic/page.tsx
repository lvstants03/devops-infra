"use client";

import React, { useEffect } from "react";
import { Search } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useDevOpsStore } from "@/store/useDevOpsStore";

export default function TrafficPage() {
  const data = useDevOpsStore((s) => s.traffic);
  const subdomainFilter = useDevOpsStore((s) => s.trafficSubdomainFilter);
  const search = useDevOpsStore((s) => s.trafficSearch);
  const setTrafficFilter = useDevOpsStore((s) => s.setTrafficFilter);
  const loading = useDevOpsStore((s) => s.loading.traffic);
  const fetchTraffic = useDevOpsStore((s) => s.fetchTraffic);

  useEffect(() => {
    fetchTraffic(false);
  }, [fetchTraffic]);

  const summary = data?.summary || {};
  const recent = (data?.recentRequests || []).filter((r: any) => {
    if (subdomainFilter && r.subdomain !== subdomainFilter) return false;
    if (
      search &&
      !`${r.ip} ${r.uri} ${r.userId} ${r.status} ${r.country} ${r.userAgent}`
        .toLowerCase()
        .includes(search.toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  return (
    <AppShell
      title="Domain Traffic & Visitors"
      subtitle="Client IPs, countries, endpoints, and HTTP status codes across *.didinova.com"
      onRefresh={() => fetchTraffic(true)}
      refreshing={Boolean(loading)}
    >
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5">
          <div className="text-xs font-medium text-slate-400">CAPTURED REQUESTS</div>
          <div className="mt-2 text-2xl font-bold text-white">
            {summary.totalCaptured || 0}
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5">
          <div className="text-xs font-medium text-slate-400">UNIQUE VISITOR IPs</div>
          <div className="mt-2 text-2xl font-bold text-cyan-400">
            {summary.uniqueIps || 0}
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5">
          <div className="text-xs font-medium text-slate-400">SUCCESS (2xx / 3xx)</div>
          <div className="mt-2 text-2xl font-bold text-emerald-400">
            {summary.status2xx || 0}
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5">
          <div className="text-xs font-medium text-slate-400">ERRORS (4xx / 5xx)</div>
          <div className="mt-2 text-2xl font-bold text-amber-400">
            {(summary.status4xx || 0) + (summary.status5xx || 0)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            4xx: {summary.status4xx || 0} | 5xx: {summary.status5xx || 0}
          </div>
        </div>
      </div>

      <div className="mb-6 grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5">
          <h2 className="mb-3 text-sm font-semibold text-white">
            Top Client IPs &amp; Sources
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[460px] text-left text-xs">
              <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                <tr>
                  <th className="py-2 pr-3">IP / Source</th>
                  <th className="py-2 pr-3">Region</th>
                  <th className="py-2 pr-3">Subdomains</th>
                  <th className="py-2 text-right">Requests</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {(data?.topVisitors || []).map((v: any) => (
                  <tr key={v.ip}>
                    <td className="py-2.5 pr-3 font-mono text-white">{v.ip}</td>
                    <td className="py-2.5 pr-3">
                      <span className="rounded bg-blue-500/15 px-2 py-0.5 text-[11px] text-blue-300">
                        {v.country}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="flex flex-wrap gap-1">
                        {v.subdomains.map((s: string) => (
                          <code
                            key={s}
                            className="rounded bg-[#090d16] px-1.5 py-0.5 text-[11px] text-slate-300"
                          >
                            {s}
                          </code>
                        ))}
                      </div>
                    </td>
                    <td className="py-2.5 text-right font-semibold text-white">
                      {v.count}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5">
          <h2 className="mb-3 text-sm font-semibold text-white">
            Traffic Distribution by Subdomain
          </h2>
          <div className="space-y-3">
            {Object.entries(summary.bySubdomain || {}).map(([sd, cnt]: [string, any]) => {
              const total = Math.max(1, summary.totalCaptured || 1);
              const pct = ((cnt / total) * 100).toFixed(1);
              return (
                <div key={sd} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-mono text-slate-200">{sd}</span>
                    <span className="text-slate-400">
                      {cnt} requests ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-[#090d16]">
                    <div
                      className="h-full rounded-full bg-blue-500"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-[#0d1322]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
          <h2 className="text-sm font-semibold text-white">
            Live Request Stream
          </h2>
          <div className="flex flex-wrap gap-2">
            <select
              value={subdomainFilter}
              onChange={(e) => setTrafficFilter({ trafficSubdomainFilter: e.target.value })}
              className="rounded-lg border border-slate-700 bg-[#090d16] px-3 py-1.5 text-xs text-white outline-none"
            >
              <option value="">All Subdomains</option>
              <option value="oneerp.didinova.com">oneerp.didinova.com</option>
              <option value="erp.didinova.com">erp.didinova.com</option>
              <option value="elevator-api.didinova.com">elevator-api.didinova.com</option>
              <option value="elevator-logic.didinova.com">elevator-logic.didinova.com</option>
              <option value="video.didinova.com">video.didinova.com</option>
            </select>
            <div className="relative">
              <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setTrafficFilter({ trafficSearch: e.target.value })}
                placeholder="Filter IP, URI, status..."
                className="rounded-lg border border-slate-700 bg-[#090d16] py-1.5 pr-3 pl-8 text-xs text-white outline-none"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-[#090d16] text-[11px] uppercase text-slate-400">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Subdomain</th>
                <th className="px-4 py-3">Client IP</th>
                <th className="px-4 py-3">Region</th>
                <th className="px-4 py-3">User ID</th>
                <th className="px-4 py-3">Endpoint</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {recent.map((r: any, idx: number) => (
                <tr key={idx} className="hover:bg-slate-800/30">
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-slate-400">
                    {r.timestamp ? r.timestamp.replace("T", " ").slice(0, 19) : "-"}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-cyan-300">{r.subdomain}</td>
                  <td className="px-4 py-2.5 font-mono text-white">{r.ip}</td>
                  <td className="px-4 py-2.5">
                    <span className="rounded bg-blue-500/15 px-2 py-0.5 text-[11px] text-blue-300">
                      {r.country}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-slate-300">{r.userId}</td>
                  <td className="max-w-sm truncate px-4 py-2.5 font-mono" title={r.uri}>
                    <span className="mr-1.5 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                      {r.method}
                    </span>
                    {r.uri}
                  </td>
                  <td className="px-4 py-2.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        r.status >= 500
                          ? "bg-red-500/15 text-red-400"
                          : r.status >= 400
                          ? "bg-amber-500/15 text-amber-400"
                          : "bg-emerald-500/15 text-emerald-400"
                      }`}
                    >
                      {r.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
