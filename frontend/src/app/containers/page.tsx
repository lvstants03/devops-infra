"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Play, RotateCw, Search, Square, Terminal } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { apiFetch } from "@/lib/api";
import { useDevOpsStore } from "@/store/useDevOpsStore";

export default function ContainersPage() {
  const router = useRouter();
  const containers = useDevOpsStore((s) => s.containers);
  const search = useDevOpsStore((s) => s.containerSearch);
  const setSearch = useDevOpsStore((s) => s.setContainerSearch);
  const setLogState = useDevOpsStore((s) => s.setLogState);
  const loading = useDevOpsStore((s) => s.loading.containers);
  const fetchContainers = useDevOpsStore((s) => s.fetchContainers);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  useEffect(() => {
    fetchContainers(false);
  }, [fetchContainers]);

  async function handleAction(name: string, action: "restart" | "start" | "stop") {
    if (!confirm(`Confirm '${action.toUpperCase()}' on container '${name}'?`)) {
      return;
    }
    const res = await apiFetch(
      `/api/containers/${encodeURIComponent(name)}/${action}`,
      { method: "POST" }
    );
    setActionMsg(res.message || res.status);
    fetchContainers(true);
  }

  const filtered = containers.filter((c) => {
    const q = search.toLowerCase();
    return (
      c.name.toLowerCase().includes(q) ||
      c.project.toLowerCase().includes(q) ||
      c.image.toLowerCase().includes(q) ||
      c.ports.join(" ").toLowerCase().includes(q)
    );
  });

  return (
    <AppShell
      title="Containers & Fleet"
      subtitle="Manage Docker Compose projects, resource usage, and container lifecycle"
      onRefresh={() => fetchContainers(true)}
      refreshing={Boolean(loading)}
    >
      {actionMsg && (
        <div className="mb-4 flex items-center justify-between rounded-lg border border-blue-500/30 bg-blue-500/10 px-4 py-2.5 text-xs text-blue-300">
          <span>{actionMsg}</span>
          <button onClick={() => setActionMsg(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      <div className="rounded-xl border border-slate-800 bg-[#0d1322]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
          <div className="text-sm font-semibold text-white">
            Docker Desktop Containers ({filtered.length})
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by container, project, port..."
              className="w-full rounded-lg border border-slate-700 bg-[#090d16] py-1.5 pr-3 pl-9 text-xs text-white outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead className="border-b border-slate-800 bg-[#090d16] text-[11px] uppercase text-slate-400">
              <tr>
                <th className="px-4 py-3">Project</th>
                <th className="px-4 py-3">Container</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">CPU / RAM</th>
                <th className="px-4 py-3">Ports</th>
                <th className="px-4 py-3">Networks</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filtered.map((c) => (
                <tr key={c.id} className="hover:bg-slate-800/30">
                  <td className="px-4 py-3">
                    <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 font-medium text-indigo-300">
                      {c.project}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-white">{c.name}</div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {c.image}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        c.state === "running"
                          ? c.status.includes("healthy")
                            ? "bg-emerald-500/15 text-emerald-400"
                            : "bg-blue-500/15 text-blue-400"
                          : "bg-amber-500/15 text-amber-400"
                      }`}
                    >
                      {c.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono">
                    <div className="text-slate-200">{c.cpuPercent}% CPU</div>
                    <div className="text-[11px] text-slate-400">
                      {c.memUsageMB} MB RAM
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {c.ports.length > 0
                        ? c.ports.map((p: string) => (
                            <code
                              key={p}
                              className="rounded bg-[#090d16] px-1.5 py-0.5 text-[11px] text-cyan-300"
                            >
                              {p}
                            </code>
                          ))
                        : "-"}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {c.networks.map((n: string) => (
                        <code
                          key={n}
                          className="rounded bg-[#090d16] px-1.5 py-0.5 text-[11px] text-slate-300"
                        >
                          {n}
                        </code>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1.5">
                      <button
                        onClick={() => {
                          setLogState({ logContainer: c.name });
                          router.push(`/logs?container=${c.name}`);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
                      >
                        <Terminal className="h-3 w-3" />
                        <span>Logs</span>
                      </button>
                      <button
                        onClick={() => handleAction(c.name, "restart")}
                        className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-300 hover:bg-amber-500/25"
                      >
                        <RotateCw className="h-3 w-3" />
                        <span>Restart</span>
                      </button>
                      {!c.isProtected &&
                        (c.state === "running" ? (
                          <button
                            onClick={() => handleAction(c.name, "stop")}
                            className="inline-flex items-center gap-1 rounded-md bg-red-500/15 px-2.5 py-1 text-[11px] font-medium text-red-300 hover:bg-red-500/25"
                          >
                            <Square className="h-3 w-3" />
                            <span>Stop</span>
                          </button>
                        ) : (
                          <button
                            onClick={() => handleAction(c.name, "start")}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/25"
                          >
                            <Play className="h-3 w-3" />
                            <span>Start</span>
                          </button>
                        ))}
                    </div>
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
