"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  Copy,
  GitBranch,
  Loader2,
  Play,
  Plus,
  Trash2,
  Webhook,
  X,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { apiFetch } from "@/lib/api";
import { useDevOpsStore } from "@/store/useDevOpsStore";

export default function CicdPage() {
  const repos = useDevOpsStore((s) => s.cicdRepos);
  const runs = useDevOpsStore((s) => s.cicdRuns);
  const runnerOnline = useDevOpsStore((s) => s.runnerOnline);
  const loading = useDevOpsStore((s) => s.loading.cicd);
  const deployingRepoIds = useDevOpsStore((s) => s.deployingRepoIds);
  const selectedRunId = useDevOpsStore((s) => s.selectedRunId);
  const setSelectedRunId = useDevOpsStore((s) => s.setSelectedRunId);
  const addDeployingRepo = useDevOpsStore((s) => s.addDeployingRepo);
  const removeDeployingRepo = useDevOpsStore((s) => s.removeDeployingRepo);
  const fetchCicd = useDevOpsStore((s) => s.fetchCicd);

  const [showAddModal, setShowAddModal] = useState(false);
  const [webhookModalRepo, setWebhookModalRepo] = useState<any>(null);
  const [copiedKey, setCopiedKey] = useState("");
  const [bannerMsg, setBannerMsg] = useState("");

  // Add repo form
  const [name, setName] = useState("");
  const [gitUrl, setGitUrl] = useState("");
  const [branch, setBranch] = useState("master");
  const [localPath, setLocalPath] = useState("D:\\Didicrew\\");
  const [composeFile, setComposeFile] = useState("docker-compose.yml");
  const [targetServices, setTargetServices] = useState("");
  const [templateType, setTemplateType] = useState("custom");
  const [servicePort, setServicePort] = useState("3000");

  const hasActiveRun =
    repos.some((r) => r.last_status === "RUNNING") ||
    runs.some((r) => r.status === "RUNNING") ||
    deployingRepoIds.length > 0;

  useEffect(() => {
    fetchCicd(false);
  }, [fetchCicd]);

  // Only poll while a build is actively running
  useEffect(() => {
    if (!hasActiveRun) return;
    const timer = setInterval(() => {
      fetchCicd(true);
    }, 3500);
    return () => clearInterval(timer);
  }, [hasActiveRun, fetchCicd]);

  async function handleDeploy(repoId: number) {
    setBannerMsg("");
    addDeployingRepo(repoId);
    try {
      const res = await apiFetch(`/api/cicd/repos/${repoId}/deploy`, {
        method: "POST",
      });
      setBannerMsg(res.message || res.status);
      if (res.status === "OK" && res.runId) {
        setSelectedRunId(Number(res.runId));
      }
      await fetchCicd(true);
    } finally {
      removeDeployingRepo(repoId);
    }
  }

  async function handleAddRepo(e: React.FormEvent) {
    e.preventDefault();
    const res = await apiFetch("/api/cicd/repos", {
      method: "POST",
      body: JSON.stringify({
        name,
        gitUrl,
        branch,
        localPath,
        composeFile,
        targetServices,
        templateType,
        servicePort: Number(servicePort) || 3000,
      }),
    });
    if (res.status === "OK") {
      setShowAddModal(false);
      setName("");
      setGitUrl("");
      setLocalPath("D:\\Didicrew\\");
      setBannerMsg(
        `Added repository '${res.repo.name}'. Click Pull & Build to clone and deploy.`
      );
      await fetchCicd(true);
    } else {
      alert(res.message || "Failed to add repository");
    }
  }

  async function handleDeleteRepo(repoId: number, repoName: string) {
    if (
      !confirm(
        `Remove '${repoName}' from CI/CD registry? (Local files are kept)`
      )
    ) {
      return;
    }
    await apiFetch(`/api/cicd/repos/${repoId}`, { method: "DELETE" });
    await fetchCicd(true);
  }

  function copyText(key: string, text: string) {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(""), 2000);
  }

  const selectedRun =
    runs.find((r) => Number(r.id) === Number(selectedRunId)) || runs[0] || null;

  return (
    <AppShell
      title="CI/CD Pipelines"
      subtitle="1-click git clone/pull, Docker Compose build &amp; GitHub Webhook automation"
      onRefresh={() => fetchCicd(true)}
      refreshing={Boolean(loading)}
    >
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0d1322] px-5 py-4">
        <div className="flex items-center gap-3">
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              runnerOnline ? "bg-emerald-400" : "bg-red-400"
            }`}
          />
          <div>
            <div className="text-sm font-semibold text-white">
              Windows Host CI/CD Runner:{" "}
              <span
                className={runnerOnline ? "text-emerald-400" : "text-red-400"}
              >
                {runnerOnline ? "ONLINE (Port 4002)" : "OFFLINE"}
              </span>
            </div>
            <div className="text-xs text-slate-400">
              Executes native git clone/pull and docker compose up -d --build on
              Windows host
            </div>
          </div>
        </div>

        <button
          onClick={() => setShowAddModal(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500"
        >
          <Plus className="h-4 w-4" />
          <span>Add Repository</span>
        </button>
      </div>

      {bannerMsg && (
        <div className="mb-4 flex items-center justify-between rounded-lg border border-blue-500/30 bg-blue-500/10 px-4 py-2.5 text-xs text-blue-300">
          <span>{bannerMsg}</span>
          <button onClick={() => setBannerMsg("")} className="underline">
            Dismiss
          </button>
        </div>
      )}

      <div className="mb-6 rounded-xl border border-slate-800 bg-[#0d1322]">
        <div className="border-b border-slate-800 px-5 py-3.5 text-sm font-semibold text-white">
          Registered Git Repositories ({repos.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-left text-xs">
            <thead className="border-b border-slate-800 bg-[#090d16] text-[11px] uppercase text-slate-400">
              <tr>
                <th className="px-4 py-3">Repository</th>
                <th className="px-4 py-3">Branch</th>
                <th className="px-4 py-3">Local Path &amp; Compose</th>
                <th className="px-4 py-3">Last Commit</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {repos.map((r) => {
                const isBusy =
                  r.last_status === "RUNNING" ||
                  deployingRepoIds.includes(r.id);
                return (
                  <tr key={r.id} className="hover:bg-slate-800/30">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-white">{r.name}</div>
                      <div className="font-mono text-[11px] text-slate-400">
                        {r.git_url}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-cyan-300">
                        <GitBranch className="h-3 w-3" />
                        {r.branch}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-300">
                      <div>{r.local_path}</div>
                      <div className="text-slate-500">
                        {r.compose_file}{" "}
                        {r.target_services ? `(${r.target_services})` : ""}
                      </div>
                    </td>
                    <td className="max-w-xs truncate px-4 py-3 text-slate-300">
                      {r.last_commit_sha ? (
                        <div>
                          <code className="text-blue-400">
                            {r.last_commit_sha}
                          </code>{" "}
                          <span className="text-slate-400">
                            {r.last_commit_message}
                          </span>
                        </div>
                      ) : (
                        <span className="text-slate-500">Not deployed yet</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          isBusy
                            ? "bg-blue-500/15 text-blue-400"
                            : r.last_status === "SUCCESS"
                            ? "bg-emerald-500/15 text-emerald-400"
                            : r.last_status === "FAILED"
                            ? "bg-red-500/15 text-red-400"
                            : "bg-slate-700/40 text-slate-300"
                        }`}
                      >
                        {isBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                        <span>{isBusy ? "RUNNING" : r.last_status}</span>
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1.5">
                        <button
                          onClick={() => handleDeploy(r.id)}
                          disabled={isBusy}
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Play className="h-3 w-3" />
                          )}
                          <span>{isBusy ? "Building..." : "Pull & Build"}</span>
                        </button>
                        <button
                          onClick={() => setWebhookModalRepo(r)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] text-slate-200 hover:bg-slate-700"
                        >
                          <Webhook className="h-3 w-3" />
                          <span>Webhook</span>
                        </button>
                        <button
                          onClick={() => handleDeleteRepo(r.id, r.name)}
                          className="rounded-md border border-slate-700 p-1.5 text-slate-400 hover:border-red-500/40 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5">
          <h2 className="mb-3 text-sm font-semibold text-white">
            Recent Deployment Runs
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                <tr>
                  <th className="py-2 pr-3">ID</th>
                  <th className="py-2 pr-3">Repository</th>
                  <th className="py-2 pr-3">Trigger</th>
                  <th className="py-2 pr-3">Duration</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {runs.map((run) => (
                  <tr
                    key={run.id}
                    onClick={() => setSelectedRunId(Number(run.id))}
                    className={`cursor-pointer hover:bg-slate-800/40 ${
                      Number(selectedRun?.id) === Number(run.id)
                        ? "bg-blue-600/15"
                        : ""
                    }`}
                  >
                    <td className="py-2.5 pr-3 font-mono text-slate-400">
                      #{run.id}
                    </td>
                    <td className="py-2.5 pr-3 font-semibold text-white">
                      {run.repo_name}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-300">
                      {run.trigger_type} ({run.triggered_by})
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-slate-400">
                      {run.duration_ms
                        ? `${(run.duration_ms / 1000).toFixed(1)}s`
                        : "-"}
                    </td>
                    <td className="py-2.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          run.status === "SUCCESS"
                            ? "bg-emerald-500/15 text-emerald-400"
                            : run.status === "RUNNING"
                            ? "bg-blue-500/15 text-blue-400"
                            : "bg-red-500/15 text-red-400"
                        }`}
                      >
                        {run.status === "RUNNING" && (
                          <Loader2 className="h-2.5 w-2.5 animate-spin" />
                        )}
                        <span>{run.status}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">
              Build Console{" "}
              {selectedRun
                ? `(#${selectedRun.id} - ${selectedRun.repo_name})`
                : ""}
            </h2>
          </div>
          <pre className="h-[280px] overflow-auto rounded-lg border border-slate-800 bg-[#050811] p-3 font-mono text-[11px] whitespace-pre-wrap text-slate-300 sm:h-[420px] sm:p-4 sm:text-xs">
            {selectedRun?.build_logs ||
              "Select a deployment run to inspect build logs..."}
          </pre>
        </div>
      </div>

      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 sm:p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-700 bg-[#0d1322] p-4 sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">
                Add Repository to CI/CD
              </h3>
              <button
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleAddRepo} className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block text-slate-400">Project Name</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Elevator Frontend Web"
                  className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 text-white outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-400">
                  GitHub Repository URL
                </label>
                <input
                  required
                  value={gitUrl}
                  onChange={(e) => setGitUrl(e.target.value)}
                  placeholder="https://github.com/username/repo.git"
                  className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 font-mono text-white outline-none"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-slate-400">Branch</label>
                  <input
                    required
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 font-mono text-white outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">
                    Docker Template
                  </label>
                  <select
                    value={templateType}
                    onChange={(e) => setTemplateType(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 text-white outline-none"
                  >
                    <option value="custom">Use existing docker-compose.yml</option>
                    <option value="node">Auto-generate Node.js Express</option>
                    <option value="nextjs">Auto-generate Next.js</option>
                    <option value="php-apache">
                      Auto-generate PHP 8.2 Apache
                    </option>
                    <option value="python-fastapi">
                      Auto-generate Python FastAPI
                    </option>
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-slate-400">
                  Local Host Path (Windows)
                </label>
                <input
                  required
                  value={localPath}
                  onChange={(e) => setLocalPath(e.target.value)}
                  placeholder="D:\Didicrew\my-new-service"
                  className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 font-mono text-white outline-none"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-slate-400">
                    Compose File
                  </label>
                  <input
                    value={composeFile}
                    onChange={(e) => setComposeFile(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 font-mono text-white outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">
                    {templateType === "custom"
                      ? "Target Service (optional)"
                      : "Container Port"}
                  </label>
                  {templateType === "custom" ? (
                    <input
                      value={targetServices}
                      onChange={(e) => setTargetServices(e.target.value)}
                      placeholder="leave empty for all"
                      className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 font-mono text-white outline-none"
                    />
                  ) : (
                    <input
                      type="number"
                      value={servicePort}
                      onChange={(e) => setServicePort(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 font-mono text-white outline-none"
                    />
                  )}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-500"
                >
                  Save Repository
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {webhookModalRepo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 sm:p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-700 bg-[#0d1322] p-4 text-xs sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">
                GitHub Auto-Deploy Webhook
              </h3>
              <button
                onClick={() => setWebhookModalRepo(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mb-4 text-slate-400">
              Add this Payload URL &amp; Secret in GitHub Repository &rarr;
              Settings &rarr; Webhooks (Content type:{" "}
              <code>application/json</code>, event:{" "}
              <code>Just the push event</code>).
            </p>
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-slate-400">Payload URL</label>
                <div className="flex gap-2">
                  <input
                    readOnly
                    value={`https://devops.didinova.com/api/cicd/webhook/${webhookModalRepo.id}`}
                    className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 font-mono text-cyan-300"
                  />
                  <button
                    onClick={() =>
                      copyText(
                        "url",
                        `https://devops.didinova.com/api/cicd/webhook/${webhookModalRepo.id}`
                      )
                    }
                    className="rounded-lg border border-slate-700 px-3 text-slate-200 hover:bg-slate-800"
                  >
                    {copiedKey === "url" ? (
                      <Check className="h-4 w-4 text-emerald-400" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-slate-400">
                  Webhook Secret
                </label>
                <div className="flex gap-2">
                  <input
                    readOnly
                    value={webhookModalRepo.webhook_secret}
                    className="flex-1 rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 font-mono text-amber-300"
                  />
                  <button
                    onClick={() =>
                      copyText("sec", webhookModalRepo.webhook_secret)
                    }
                    className="rounded-lg border border-slate-700 px-3 text-slate-200 hover:bg-slate-800"
                  >
                    {copiedKey === "sec" ? (
                      <Check className="h-4 w-4 text-emerald-400" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
