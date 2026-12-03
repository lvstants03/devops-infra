"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, Gamepad2, Send } from "lucide-react";

async function fetchIpWithTimeout(url: string, timeoutMs = 2500): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return "";
    const data = await res.json();
    return typeof data?.ip === "string" ? data.ip.trim() : "";
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

export default function RequestGameAccessPage() {
  const [email, setEmail] = useState("");
  const [testerName, setTesterName] = useState("");
  const [note, setNote] = useState("");
  const [ipv4, setIpv4] = useState("");
  const [ipv6, setIpv6] = useState("");
  const [detectingIp, setDetectingIp] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [submittedInfo, setSubmittedInfo] = useState<{
    email: string;
    ips: string[];
  } | null>(null);

  useEffect(() => {
    let active = true;
    async function detect() {
      const [v4, v64] = await Promise.all([
        fetchIpWithTimeout("https://api.ipify.org?format=json"),
        fetchIpWithTimeout("https://api64.ipify.org?format=json"),
      ]);
      if (!active) return;
      if (v4 && !v4.includes(":")) setIpv4(v4);
      if (v64 && v64.includes(":")) setIpv6(v64);
      setDetectingIp(false);
    }
    detect();
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/game-gate/request-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          testerName: testerName.trim(),
          note: note.trim(),
          ipv4,
          ipv6,
        }),
      });
      const data = await res.json();
      if (res.ok && data.status === "OK") {
        const reqData = data.request || {};
        const ips = Array.from(
          new Set(
            [reqData.client_ip, reqData.ipv4, reqData.ipv6].filter(Boolean)
          )
        ) as string[];
        setSubmittedInfo({ email: email.trim(), ips });
      } else {
        setError(data.message || "Failed to submit request");
      }
    } catch {
      setError("Unable to reach server. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#090d16] px-4 py-8 text-slate-200">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#0d1322] p-6 shadow-2xl sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-600 to-cyan-600 text-white">
            <Gamepad2 className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-base font-semibold text-white sm:text-lg">
              Elevator Survival — Tester Access
            </h1>
            <p className="text-xs text-slate-400">
              Submit your email &amp; current network IP for approval
            </p>
          </div>
        </div>

        {submittedInfo ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-200">
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                <span>Request Submitted</span>
              </div>
              <p className="mb-2 text-slate-300">
                Your registration for <strong>{submittedInfo.email}</strong> has been
                sent to the admin team.
              </p>
              <div className="rounded-lg bg-[#090d16] p-2.5 font-mono text-[11px] text-cyan-300">
                Captured IPs: {submittedInfo.ips.join(", ") || "Detected on server"}
              </div>
            </div>
            <button
              onClick={() => {
                setSubmittedInfo(null);
                setEmail("");
                setNote("");
              }}
              className="w-full rounded-lg border border-slate-700 py-2 text-xs text-slate-300 hover:bg-slate-800"
            >
              Submit another request
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            <div>
              <label className="mb-1.5 block font-medium text-slate-300">
                Email Address *
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tester@gmail.com"
                className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2.5 text-sm text-white outline-none focus:border-cyan-500"
              />
            </div>

            <div>
              <label className="mb-1.5 block font-medium text-slate-300">
                Your Name / Nickname
              </label>
              <input
                type="text"
                value={testerName}
                onChange={(e) => setTesterName(e.target.value)}
                placeholder="e.g. Minh Trung (QA)"
                className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2.5 text-sm text-white outline-none focus:border-cyan-500"
              />
            </div>

            <div>
              <label className="mb-1.5 block font-medium text-slate-300">
                Device / Note (Optional)
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. iPhone 15 Wi-Fi / Office PC"
                className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2.5 text-sm text-white outline-none focus:border-cyan-500"
              />
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#090d16] p-3 text-[11px] text-slate-400">
              <div className="mb-1 font-medium text-slate-300">
                Detected Network IPs (auto-attached):
              </div>
              {detectingIp ? (
                <span>Detecting IPv4 / IPv6...</span>
              ) : (
                <div className="space-y-0.5 font-mono text-cyan-300">
                  <div>IPv4: {ipv4 || "Server-detected"}</div>
                  {ipv6 && <div>IPv6: {ipv6}</div>}
                </div>
              )}
            </div>

            {error && (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              <span>{submitting ? "Submitting..." : "Request Access"}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
