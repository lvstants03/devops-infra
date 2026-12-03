"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  Box,
  Cloud,
  Cpu,
  Globe,
  HardDrive,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useDevOpsStore } from "@/store/useDevOpsStore";

export default function OverviewPage() {
  const containers = useDevOpsStore((s) => s.containers);
  const traffic = useDevOpsStore((s) => s.traffic);
  const healthEndpoints = useDevOpsStore((s) => s.healthEndpoints);
  const tunnel = useDevOpsStore((s) => s.tunnel);
  const loading = useDevOpsStore((s) => s.loading);
  const fetchOverview = useDevOpsStore((s) => s.fetchOverview);

  useEffect(() => {
    fetchOverview(false);
  }, [fetchOverview]);

  const refreshing = Boolean(loading.containers || loading.traffic || loading.health);
  const runningCount = containers.filter((c) => c.state === "running").length;
  const totalRam = containers.reduce((a, c) => a + (c.memUsageMB || 0), 0).toFixed(0);
  const totalCpu = containers.reduce((a, c) => a + (c.cpuPercent || 0), 0).toFixed(1);
  const onlineEndpoints = healthEndpoints.filter((e: any) => e.online).length;
  const totalEndpoints = healthEndpoints.length;

  return (
    <AppShell
      title="Infrastructure Overview"
      subtitle="Real-time Docker Desktop fleet, Cloudflare Tunnel & endpoint health"
      onRefresh={() => fetchOverview(true)}
      refreshing={refreshing}
    >
      {/* KPI Grid */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>CONTAINERS ONLINE</span>
            <Box className="h-4 w-4 text-blue-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-white">
            {runningCount} / {containers.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Active across Compose projects
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>MEMORY &amp; CPU LOAD</span>
            <Cpu className="h-4 w-4 text-indigo-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-white">{totalRam} MB</div>
          <div className="mt-1 text-xs text-slate-500">
            Aggregate CPU: {totalCpu}%
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>ENDPOINTS HEALTHY</span>
            <Activity className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-emerald-400">
            {onlineEndpoints} / {totalEndpoints}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Public HTTPS via Cloudflare Edge
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>CAPTURED REQUESTS</span>
            <Globe className="h-4 w-4 text-cyan-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-white">
            {traffic?.summary?.totalCaptured || 0}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Unique IPs: {traffic?.summary?.uniqueIps || 0}
          </div>
        </div>
      </div>

      {/* Services & Tunnel */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">
              Public Services &amp; Latency
            </h2>
            <Link
              href="/api-health"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300"
            >
              <span>Inspect API</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="space-y-3">
            {healthEndpoints.map((ep: any) => (
              <div
                key={ep.subdomain}
                className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-[#090d16] px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-white">
                    {ep.name}
                  </div>
                  <a
                    href={ep.docsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-blue-400 hover:underline"
                  >
                    {ep.subdomain}
                  </a>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono text-xs text-slate-400">
                    {ep.latencyMs} ms
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      ep.online
                        ? "bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30"
                        : "bg-red-500/15 text-red-400 ring-1 ring-red-500/30"
                    }`}
                  >
                    {ep.online ? "ONLINE" : "OFFLINE"}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">
              Cloudflare Tunnel QUIC Edge Links
            </h2>
            <Link
              href="/tunnel"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300"
            >
              <span>View Config</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="space-y-3">
            {(tunnel?.connections || []).map((c: any) => (
              <div
                key={c.connIndex}
                className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-[#090d16] px-4 py-3"
              >
                <div className="flex items-center gap-3">
                  <Cloud className="h-4 w-4 text-blue-400" />
                  <div>
                    <div className="text-xs font-semibold text-white">
                      Connection #{c.connIndex} &bull; {c.datacenter.toUpperCase()}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {c.edgeIp}
                    </div>
                  </div>
                </div>
                <span className="rounded-md bg-blue-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-blue-400">
                  {c.protocol.toUpperCase()}
                </span>
              </div>
            ))}
            {(!tunnel?.connections || tunnel.connections.length === 0) && (
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <HardDrive className="h-4 w-4" />
                <span>Waiting for tunnel edge connection telemetry...</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
