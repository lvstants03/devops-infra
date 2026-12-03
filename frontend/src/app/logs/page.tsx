"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Download, Search } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { apiFetch } from "@/lib/api";
import { useDevOpsStore } from "@/store/useDevOpsStore";

function LogsContent() {
  const searchParams = useSearchParams();
  const queryContainer = searchParams.get("container");

  const containers = useDevOpsStore((s) => s.containers);
  const fetchContainers = useDevOpsStore((s) => s.fetchContainers);
  const selected = useDevOpsStore((s) => s.logContainer);
  const level = useDevOpsStore((s) => s.logLevel);
  const tail = useDevOpsStore((s) => s.logTail);
  const filter = useDevOpsStore((s) => s.logFilter);
  const setLogState = useDevOpsStore((s) => s.setLogState);

  const [lines, setLines] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const termRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetchContainers(false);
    if (queryContainer && queryContainer !== selected) {
      setLogState({ logContainer: queryContainer });
    }
  }, [fetchContainers, queryContainer, selected, setLogState]);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch(
        `/api/logs/${encodeURIComponent(selected)}?tail=${tail}&level=${level}&filter=${encodeURIComponent(filter)}`
      );
      if (res.status === "OK") {
        setLines(res.lines || []);
        setTimeout(() => {
          if (termRef.current) {
            termRef.current.scrollTop = termRef.current.scrollHeight;
          }
        }, 50);
      }
    } finally {
      setLoading(false);
    }
  }, [selected, tail, level, filter]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  function downloadLog() {
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${selected}-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.log`;
    a.click();
  }

  const containerNames =
    containers.length > 0 ? containers.map((c) => c.name) : [selected];

  return (
    <AppShell
      title="Centralized Live Logs"
      subtitle="Inspect stdout/stderr streams from any running Docker container"
      onRefresh={loadLogs}
      refreshing={loading}
    >
      <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-4">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
            <select
              value={selected}
              onChange={(e) => setLogState({ logContainer: e.target.value })}
              className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-1.5 text-xs text-white outline-none sm:w-auto"
            >
              {containerNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>

            <select
              value={level}
              onChange={(e) => setLogState({ logLevel: e.target.value })}
              className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-1.5 text-xs text-white outline-none sm:w-auto"
            >
              <option value="ALL">All Levels</option>
              <option value="HTTP">HTTP Requests Only</option>
              <option value="WARN">Warnings / 4xx</option>
              <option value="ERROR">Errors / 5xx</option>
            </select>

            <select
              value={tail}
              onChange={(e) => setLogState({ logTail: e.target.value })}
              className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-1.5 text-xs text-white outline-none sm:w-auto"
            >
              <option value="100">Last 100 lines</option>
              <option value="250">Last 250 lines</option>
              <option value="500">Last 500 lines</option>
              <option value="1000">Last 1000 lines</option>
            </select>

            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={filter}
                onChange={(e) => setLogState({ logFilter: e.target.value })}
                onKeyDown={(e) => e.key === "Enter" && loadLogs()}
                placeholder="Search keyword..."
                className="w-full rounded-lg border border-slate-700 bg-[#090d16] py-1.5 pr-3 pl-8 text-xs text-white outline-none"
              />
            </div>
          </div>

          <button
            onClick={downloadLog}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 sm:w-auto"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export .log</span>
          </button>
        </div>

        <div
          ref={termRef}
          className="h-[55vh] overflow-y-auto rounded-lg border border-slate-800 bg-[#050811] p-3 font-mono text-[11px] leading-relaxed sm:h-[580px] sm:p-4 sm:text-xs"
        >
          {lines.length === 0 ? (
            <div className="text-slate-500">No log lines match the current filter.</div>
          ) : (
            lines.map((line, i) => {
              const cls = /error|err|exception|5\d\d/i.test(line)
                ? "text-red-400"
                : /warn|wrn|4\d\d/i.test(line)
                ? "text-amber-300"
                : "text-slate-300";
              return (
                <div key={i} className={`${cls} break-all`}>
                  {line}
                </div>
              );
            })
          )}
        </div>
      </div>
    </AppShell>
  );
}

export default function LogsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-xs text-slate-400">Loading logs...</div>}>
      <LogsContent />
    </Suspense>
  );
}
