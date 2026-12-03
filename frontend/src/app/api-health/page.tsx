"use client";

import React, { useEffect, useState } from "react";
import { ExternalLink, Send } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { apiFetch } from "@/lib/api";
import { useDevOpsStore } from "@/store/useDevOpsStore";

export default function ApiHealthPage() {
  const endpoints = useDevOpsStore((s) => s.healthEndpoints);
  const loading = useDevOpsStore((s) => s.loading.health);
  const fetchHealthAndTunnel = useDevOpsStore((s) => s.fetchHealthAndTunnel);

  const [method, setMethod] = useState("GET");
  const [url, setUrl] = useState(
    "http://elevator-api-server:80/api/character/profile?user_id=user_001"
  );
  const [body, setBody] = useState("");
  const [testResult, setTestResult] = useState<string>(
    "Click Send to inspect live response payload & latency..."
  );
  const [swaggerUrl, setSwaggerUrl] = useState(
    "https://elevator-api.didinova.com/docs"
  );

  useEffect(() => {
    fetchHealthAndTunnel(false);
  }, [fetchHealthAndTunnel]);

  async function runProxyTest(m = method, targetUrl = url) {
    setTestResult(`Requesting ${m} ${targetUrl}...`);
    const res = await apiFetch("/api/proxy-test", {
      method: "POST",
      body: JSON.stringify({ method: m, url: targetUrl, body }),
    });
    setTestResult(JSON.stringify(res, null, 2));
  }

  return (
    <AppShell
      title="API Health &amp; Swagger Explorer"
      subtitle="Internal latency checks, live request tester, and OpenAPI documentation"
      onRefresh={() => fetchHealthAndTunnel(true)}
      refreshing={Boolean(loading)}
    >
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {endpoints.map((ep) => (
          <div
            key={ep.subdomain}
            className="rounded-xl border border-slate-800 bg-[#0d1322] p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-xs font-medium text-slate-400">
                {ep.name}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  ep.online
                    ? "bg-emerald-500/15 text-emerald-400"
                    : "bg-red-500/15 text-red-400"
                }`}
              >
                {ep.online ? "ONLINE" : "OFFLINE"}
              </span>
            </div>
            <div className="mt-2 font-mono text-xl font-bold text-white">
              {ep.latencyMs} ms
            </div>
            <a
              href={ep.docsUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-1 inline-flex items-center gap-1 truncate text-[11px] text-blue-400 hover:underline"
            >
              <span>{ep.subdomain.replace("https://", "")}</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5">
          <h2 className="mb-3 text-sm font-semibold text-white">
            API Request Tester
          </h2>
          <div className="mb-3 flex flex-wrap gap-1.5">
            {[
              {
                label: "Elevator Health",
                url: "http://elevator-api-server:80/api/health",
              },
              {
                label: "Character Profile",
                url: "http://elevator-api-server:80/api/character/profile?user_id=user_001",
              },
              {
                label: "Logic Health",
                url: "http://elevator-logic-server:2567/health",
              },
              {
                label: "OneERP Live",
                url: "http://oneerp-backend-1:3000/api/v1/health/live",
              },
            ].map((preset) => (
              <button
                key={preset.label}
                onClick={() => {
                  setMethod("GET");
                  setUrl(preset.url);
                  runProxyTest("GET", preset.url);
                }}
                className="rounded-md border border-slate-700 bg-[#090d16] px-2.5 py-1 text-[11px] text-slate-300 hover:border-slate-500 hover:text-white"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="mb-3 flex flex-col gap-2 sm:flex-row">
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-2.5 py-2 text-xs text-white outline-none sm:w-24"
            >
              <option value="GET">GET</option>
              <option value="POST">POST</option>
              <option value="PUT">PUT</option>
              <option value="DELETE">DELETE</option>
            </select>
            <input
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="w-full flex-1 rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 font-mono text-xs text-white outline-none"
            />
            <button
              onClick={() => runProxyTest()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500 sm:w-auto"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Send</span>
            </button>
          </div>

          <textarea
            rows={3}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder='Optional JSON body for POST/PUT...'
            className="mb-3 w-full rounded-lg border border-slate-700 bg-[#090d16] p-3 font-mono text-xs text-white outline-none"
          />

          <pre className="h-80 overflow-auto rounded-lg border border-slate-800 bg-[#050811] p-4 font-mono text-xs text-slate-300">
            {testResult}
          </pre>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">
              Embedded Swagger UI
            </h2>
            <div className="flex gap-2">
              <button
                onClick={() =>
                  setSwaggerUrl("https://elevator-api.didinova.com/docs")
                }
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                  swaggerUrl.includes("elevator-api")
                    ? "bg-blue-600 text-white"
                    : "border border-slate-700 text-slate-300"
                }`}
              >
                Elevator API
              </button>
              <button
                onClick={() => setSwaggerUrl("https://video.didinova.com/docs")}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                  swaggerUrl.includes("video.didinova")
                    ? "bg-blue-600 text-white"
                    : "border border-slate-700 text-slate-300"
                }`}
              >
                VideoCrew API
              </button>
              <a
                href={swaggerUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:text-white"
              >
                <span>Open</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
          <iframe
            src={swaggerUrl}
            className="h-[380px] w-full rounded-lg border border-slate-800 bg-white sm:h-[500px]"
          />
        </div>
      </div>
    </AppShell>
  );
}
