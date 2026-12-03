"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Lock, ShieldCheck, Terminal, User } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // 2FA / New Device Challenge state
  const [challenge, setChallenge] = useState<{
    deviceId: number;
    deviceName: string;
    emailSent: boolean;
    emailMasked: string;
    message: string;
  } | null>(null);
  const [otpCode, setOtpCode] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();

      if (data.status === "CHALLENGE_REQUIRED") {
        setChallenge({
          deviceId: data.deviceId,
          deviceName: data.deviceName,
          emailSent: data.emailSent,
          emailMasked: data.emailMasked,
          message: data.message,
        });
        return;
      }

      if (!res.ok || data.status !== "OK") {
        setError(data.message || "Invalid username or password");
      } else {
        router.push("/");
        router.refresh();
      }
    } catch {
      setError("Unable to reach authentication service");
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyDevice(e: React.FormEvent) {
    e.preventDefault();
    if (!challenge) return;
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/verify-device", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          deviceId: challenge.deviceId,
          otpCode: otpCode.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (data.status === "OK") {
        router.push("/");
        router.refresh();
      } else {
        setError(data.message || "Verification failed");
      }
    } catch {
      setError("Unable to reach verification service");
    } finally {
      setLoading(false);
    }
  }

  async function handleResendOtp() {
    if (!challenge) return;
    setError("");
    const res = await fetch("/api/auth/resend-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ deviceId: challenge.deviceId }),
    });
    const data = await res.json();
    setChallenge((prev) =>
      prev ? { ...prev, message: data.message || "OTP resent." } : prev
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#090d16] px-4 py-6">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#0d1322] p-5 shadow-2xl sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white sm:h-11 sm:w-11">
            <Terminal className="h-5 w-5 sm:h-6 sm:w-6" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-semibold text-white sm:text-lg">
              Didicrew DevOps Control Plane
            </h1>
            <p className="text-xs text-slate-400">
              Infrastructure &amp; Observability Console
            </p>
          </div>
        </div>

        {!challenge ? (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-400">
                Username or Email
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-500" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoCapitalize="none"
                  autoCorrect="off"
                  required
                  className="w-full rounded-lg border border-slate-700 bg-[#090d16] py-2 pr-3 pl-9 text-sm text-white outline-none focus:border-blue-500"
                  placeholder="admin"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-400">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-500" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-700 bg-[#090d16] py-2 pr-3 pl-9 text-sm text-white outline-none focus:border-blue-500"
                  placeholder="Enter your password"
                />
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>{loading ? "Authenticating..." : "Sign In"}</span>
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyDevice} className="space-y-4">
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              <div className="font-semibold">
                New Device Verification Required (#{challenge.deviceId})
              </div>
              <div className="mt-1 text-amber-300/80">
                {challenge.deviceName} &bull; {challenge.emailMasked}
              </div>
              <div className="mt-1.5 text-slate-300">{challenge.message}</div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-400">
                6-Digit Email OTP (optional if approved by Admin)
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-500" />
                <input
                  type="text"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  maxLength={6}
                  className="w-full rounded-lg border border-slate-700 bg-[#090d16] py-2 pr-3 pl-9 font-mono text-sm tracking-widest text-white outline-none focus:border-blue-500"
                  placeholder="123456"
                />
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
                {error}
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setChallenge(null);
                  setOtpCode("");
                  setError("");
                }}
                className="rounded-lg border border-slate-700 px-3 py-2.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Back
              </button>
              <button
                type="button"
                onClick={handleResendOtp}
                className="rounded-lg border border-slate-700 px-3 py-2.5 text-xs font-medium text-blue-300 hover:bg-slate-800"
              >
                Resend OTP
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>
                  {loading
                    ? "Verifying..."
                    : otpCode.trim()
                    ? "Verify OTP"
                    : "Check Admin Approval"}
                </span>
              </button>
            </div>
          </form>
        )}

        <div className="mt-6 border-t border-slate-800/80 pt-4 text-center text-[11px] text-slate-500">
          Protected by bcrypt hashing, Trusted Device 2FA &amp; HttpOnly JWT
        </div>
      </div>
    </div>
  );
}
