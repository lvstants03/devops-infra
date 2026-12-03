"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Check, Copy, Gamepad2, ShieldCheck, UserCheck, XCircle } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { apiFetch } from "@/lib/api";
import { useDevOpsStore } from "@/store/useDevOpsStore";

interface AccessRequest {
  id: number;
  email: string;
  tester_name: string;
  note: string;
  client_ip: string;
  ipv4: string;
  ipv6: string;
  user_agent: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reviewed_by?: string | null;
  created_at: string;
}

export default function GameAccessPage() {
  const allowedIps = useDevOpsStore((s) => s.allowedIps);
  const gameWhitelist = useDevOpsStore((s) => s.gameWhitelist);
  const fetchAdminData = useDevOpsStore((s) => s.fetchAdminData);

  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [loadingReqs, setLoadingReqs] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const [newIp, setNewIp] = useState("");
  const [newIpLabel, setNewIpLabel] = useState("");
  const [newGameEmail, setNewGameEmail] = useState("");
  const [newGameNote, setNewGameNote] = useState("");

  const loadAll = useCallback(
    async (force = false) => {
      setLoadingReqs(true);
      try {
        await fetchAdminData(force);
        const res = await apiFetch("/api/admin/game-requests").catch(() => null);
        if (res?.status === "OK") {
          setRequests(res.requests || []);
        }
      } finally {
        setLoadingReqs(false);
      }
    },
    [fetchAdminData]
  );

  useEffect(() => {
    loadAll(true);
  }, [loadAll]);

  async function fetchPublicIpWithTimeout(url: string, timeoutMs = 2500): Promise<string | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, { signal: controller.signal });
      if (!resp.ok) return null;
      const data = await resp.json();
      return typeof data?.ip === "string" && data.ip.trim() ? data.ip.trim() : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function handleAddMyIp() {
    const [backendRes, ipv4Res, ipv64Res] = await Promise.allSettled([
      apiFetch("/api/admin/my-ip"),
      fetchPublicIpWithTimeout("https://api.ipify.org?format=json"),
      fetchPublicIpWithTimeout("https://api64.ipify.org?format=json"),
    ]);

    const candidates = new Set<string>();
    if (backendRes.status === "fulfilled" && backendRes.value?.status === "OK" && backendRes.value?.ip) {
      candidates.add(String(backendRes.value.ip).trim());
    }
    if (ipv4Res.status === "fulfilled" && ipv4Res.value) {
      candidates.add(ipv4Res.value);
    }
    if (ipv64Res.status === "fulfilled" && ipv64Res.value) {
      candidates.add(ipv64Res.value);
    }

    const ips = Array.from(candidates).filter((ip) => ip && ip !== "unknown");
    if (ips.length === 0) return;

    await Promise.all(
      ips.map((ip) =>
        apiFetch("/api/admin/allowed-ips", {
          method: "POST",
          body: JSON.stringify({
            ipAddress: ip,
            label: ip.includes(":") ? "Added from Admin UI (IPv6)" : "Added from Admin UI (IPv4)",
          }),
        })
      )
    );
    loadAll(true);
  }

  async function handleAddAllowedIp(e: React.FormEvent) {
    e.preventDefault();
    if (!newIp.trim()) return;
    await apiFetch("/api/admin/allowed-ips", {
      method: "POST",
      body: JSON.stringify({
        ipAddress: newIp.trim(),
        label: newIpLabel.trim() || "Approved IP",
      }),
    });
    setNewIp("");
    setNewIpLabel("");
    loadAll(true);
  }

  async function handleDeleteAllowedIp(id: number) {
    await apiFetch(`/api/admin/allowed-ips/${id}`, { method: "DELETE" });
    loadAll(true);
  }

  async function handleAddGameEmail(e: React.FormEvent) {
    e.preventDefault();
    if (!newGameEmail.trim()) return;
    await apiFetch("/api/admin/game-whitelist", {
      method: "POST",
      body: JSON.stringify({ email: newGameEmail.trim(), note: newGameNote.trim() }),
    });
    setNewGameEmail("");
    setNewGameNote("");
    loadAll(true);
  }

  async function handleDeleteGameEmail(id: number) {
    await apiFetch(`/api/admin/game-whitelist/${id}`, { method: "DELETE" });
    loadAll(true);
  }

  async function handleApproveRequest(id: number, includeIpv6Prefix: boolean) {
    await apiFetch(`/api/admin/game-requests/${id}/approve`, {
      method: "POST",
      body: JSON.stringify({ includeIpv6Prefix }),
    });
    loadAll(true);
  }

  async function handleRejectRequest(id: number) {
    await apiFetch(`/api/admin/game-requests/${id}/reject`, {
      method: "POST",
    });
    loadAll(true);
  }

  async function copyRegistrationLink() {
    const url = "https://devops.didinova.com/request-access";
    await navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  }

  const pendingCount = requests.filter((r) => r.status === "PENDING").length;

  return (
    <AppShell
      title="Game Access Control"
      subtitle="Manage elevator.didinova.com IP whitelist, tester emails, and registration queue"
      onRefresh={() => loadAll(true)}
      refreshing={loadingReqs}
    >
      {/* Top Banner: Public Tester Registration Link */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0d1322] p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
            <Gamepad2 className="h-5 w-5" />
          </div>
          <div>
            <div className="text-xs font-semibold text-white">
              Tester Self-Registration URL
            </div>
            <div className="font-mono text-[11px] text-cyan-300">
              https://devops.didinova.com/request-access
            </div>
          </div>
        </div>
        <button
          onClick={copyRegistrationLink}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
        >
          {copiedLink ? (
            <Check className="h-3.5 w-3.5 text-emerald-400" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
          <span>{copiedLink ? "Copied Link" : "Copy Tester Link"}</span>
        </button>
      </div>

      {/* Pending & Recent Tester Access Requests */}
      <div className="mb-6 rounded-xl border border-slate-800 bg-[#0d1322] p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <UserCheck className="h-4 w-4 text-cyan-400" />
            <span>Tester Access Requests</span>
            {pendingCount > 0 && (
              <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] text-amber-300">
                {pendingCount} pending
              </span>
            )}
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="py-2 pr-3">Tester</th>
                <th className="py-2 pr-3">Captured IPs</th>
                <th className="py-2 pr-3">Note / Device</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {requests.map((r) => {
                const ips = Array.from(
                  new Set([r.client_ip, r.ipv4, r.ipv6].filter(Boolean))
                );
                const hasIpv6 = ips.some((ip) => ip.includes(":"));
                return (
                  <tr key={r.id}>
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold text-white">{r.email}</div>
                      {r.tester_name && (
                        <div className="text-[11px] text-slate-400">{r.tester_name}</div>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-cyan-300">
                      {ips.map((ip) => (
                        <div key={ip}>{ip}</div>
                      ))}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-400">
                      <div>{r.note || "-"}</div>
                      <div className="max-w-[200px] truncate text-[10px] text-slate-500">
                        {r.user_agent}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          r.status === "APPROVED"
                            ? "bg-emerald-500/15 text-emerald-400"
                            : r.status === "PENDING"
                            ? "bg-amber-500/15 text-amber-300"
                            : "bg-red-500/15 text-red-400"
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="whitespace-nowrap py-2.5 text-right">
                      {r.status === "PENDING" ? (
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            onClick={() => handleApproveRequest(r.id, false)}
                            className="inline-flex items-center gap-1 rounded bg-emerald-600/20 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-600/35"
                          >
                            <ShieldCheck className="h-3 w-3" />
                            <span>Approve</span>
                          </button>
                          {hasIpv6 && (
                            <button
                              onClick={() => handleApproveRequest(r.id, true)}
                              className="rounded bg-blue-600/20 px-2 py-1 text-[11px] font-medium text-blue-300 hover:bg-blue-600/35"
                              title="Also whitelist /64 IPv6 prefix"
                            >
                              + /64
                            </button>
                          )}
                          <button
                            onClick={() => handleRejectRequest(r.id)}
                            className="inline-flex items-center gap-1 rounded bg-red-500/15 px-2 py-1 text-[11px] text-red-300 hover:bg-red-500/25"
                          >
                            <XCircle className="h-3 w-3" />
                            <span>Reject</span>
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-500">
                          {r.reviewed_by ? `by ${r.reviewed_by}` : "-"}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {requests.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-5 text-center text-slate-500">
                    No tester access requests yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Allowed IPs & Tester Email Whitelist */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">
              Allowed IPs (elevator.didinova.com)
            </h2>
            <button
              type="button"
              onClick={handleAddMyIp}
              className="rounded bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-500"
            >
              + Add My Current IP
            </button>
          </div>
          <form onSubmit={handleAddAllowedIp} className="mb-3 flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              placeholder="IPv4 / IPv6 prefix (e.g. 117.5.143.135)"
              value={newIp}
              onChange={(e) => setNewIp(e.target.value)}
              required
              className="w-full flex-1 rounded-lg border border-slate-700 bg-[#090d16] px-3 py-1.5 font-mono text-xs text-white outline-none"
            />
            <input
              type="text"
              placeholder="Label"
              value={newIpLabel}
              onChange={(e) => setNewIpLabel(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-1.5 text-xs text-white outline-none sm:w-32"
            />
            <button
              type="submit"
              className="w-full rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 sm:w-auto"
            >
              Add
            </button>
          </form>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-left text-xs">
              <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                <tr>
                  <th className="py-2 pr-3">IP Address</th>
                  <th className="py-2 pr-3">Label</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {allowedIps.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2 pr-3 font-mono text-cyan-300">{item.ip_address}</td>
                    <td className="py-2 pr-3 text-slate-300">{item.label}</td>
                    <td className="py-2 text-right">
                      <button
                        onClick={() => handleDeleteAllowedIp(item.id)}
                        className="rounded bg-red-500/15 px-2 py-0.5 text-[11px] text-red-300 hover:bg-red-500/25"
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-4 sm:p-5">
          <h2 className="mb-3 text-sm font-semibold text-white">
            Game Tester Email Whitelist
          </h2>
          <form onSubmit={handleAddGameEmail} className="mb-3 flex flex-col gap-2 sm:flex-row">
            <input
              type="email"
              placeholder="tester@gmail.com"
              value={newGameEmail}
              onChange={(e) => setNewGameEmail(e.target.value)}
              required
              className="w-full flex-1 rounded-lg border border-slate-700 bg-[#090d16] px-3 py-1.5 text-xs text-white outline-none"
            />
            <input
              type="text"
              placeholder="Note"
              value={newGameNote}
              onChange={(e) => setNewGameNote(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-1.5 text-xs text-white outline-none sm:w-32"
            />
            <button
              type="submit"
              className="w-full rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 sm:w-auto"
            >
              Add
            </button>
          </form>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-left text-xs">
              <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                <tr>
                  <th className="py-2 pr-3">Email</th>
                  <th className="py-2 pr-3">Note</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {gameWhitelist.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2 pr-3 font-medium text-white">{item.email}</td>
                    <td className="py-2 pr-3 text-slate-400">{item.note || "-"}</td>
                    <td className="py-2 text-right">
                      <button
                        onClick={() => handleDeleteGameEmail(item.id)}
                        className="rounded bg-red-500/15 px-2 py-0.5 text-[11px] text-red-300 hover:bg-red-500/25"
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
