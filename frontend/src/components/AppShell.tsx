"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  Box,
  Cloud,
  Database,
  Gamepad2,
  GitBranch,
  Globe,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  ScrollText,
  Shield,
  Terminal,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { canAccessPath, hasAnyRole, ROUTE_ALLOWED_ROLES } from "@/lib/rbac";
import { useDevOpsStore } from "@/store/useDevOpsStore";

interface AppShellProps {
  title: string;
  subtitle?: string;
  onRefresh?: () => void;
  refreshing?: boolean;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/containers", label: "Containers & Fleet", icon: Box },
  { href: "/cicd", label: "CI/CD Pipelines", icon: GitBranch },
  { href: "/traffic", label: "Domain Traffic", icon: Globe },
  { href: "/logs", label: "Live Logs", icon: ScrollText },
  { href: "/api-health", label: "API Health & Swagger", icon: Activity },
  { href: "/database", label: "Database Explorer", icon: Database },
  { href: "/tunnel", label: "Cloudflare Tunnel", icon: Cloud },
  { href: "/game-access", label: "Game Access Control", icon: Gamepad2 },
  { href: "/admin", label: "Auth & Audit Logs", icon: Shield },
];

export function AppShell({
  title,
  subtitle,
  onRefresh,
  refreshing,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const user = useDevOpsStore((s) => s.user);
  const fetchUser = useDevOpsStore((s) => s.fetchUser);
  const clearSession = useDevOpsStore((s) => s.clearSession);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    fetchUser();
  }, [fetchUser]);

  async function handleLogout() {
    await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    clearSession();
    router.push("/login");
  }

  return (
    <div className="flex min-h-screen overflow-x-hidden bg-[#090d16] text-slate-200">
      {/* Mobile Sidebar Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-slate-800/80 bg-[#0d1322] transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-800/80 px-5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-sm">
              <Terminal className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-semibold tracking-tight text-white">
                Didicrew Ops
              </div>
              <div className="text-[11px] font-medium text-slate-400">
                didinova.com
              </div>
            </div>
          </div>
          <button
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
            onClick={() => setMobileOpen(false)}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4">
          {user &&
            NAV_ITEMS.filter((item) =>
              hasAnyRole(user, ROUTE_ALLOWED_ROLES[item.href] || ["SUPER_ADMIN"])
            ).map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                    active
                      ? "bg-blue-600/15 text-blue-400 ring-1 ring-inset ring-blue-500/30"
                      : "text-slate-400 hover:bg-slate-800/60 hover:text-slate-100"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
        </nav>

        <div className="border-t border-slate-800/80 p-4">
          {user ? (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-white">
                  {user.username}
                </div>
                <div className="truncate text-[11px] font-medium text-emerald-400">
                  {(user.roles && user.roles.length > 0 ? user.roles : [user.role]).join(", ")}
                </div>
              </div>
              <button
                onClick={handleLogout}
                title="Sign out"
                className="rounded-md border border-slate-700/80 p-2 text-slate-400 transition-colors hover:border-slate-600 hover:bg-slate-800 hover:text-white"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="text-xs text-slate-500">Verifying session...</div>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex min-h-16 items-center justify-between gap-2 border-b border-slate-800/80 bg-[#0b101d]/90 px-3 py-2 backdrop-blur sm:px-4 lg:px-8">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              className="shrink-0 rounded-md p-2 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
              onClick={() => setMobileOpen(true)}
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold text-white sm:text-base">{title}</h1>
              {subtitle && (
                <p className="truncate text-[11px] text-slate-400 sm:text-xs">{subtitle}</p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <span className="hidden items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-400 sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Tunnel Connected
            </span>
            {onRefresh && (
              <button
                onClick={onRefresh}
                disabled={refreshing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700 disabled:opacity-50 sm:px-3"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                />
                <span className="hidden sm:inline">Refresh</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-4 lg:p-8">
          {user && !canAccessPath(user, pathname) ? (
            <div className="mx-auto mt-10 max-w-md rounded-2xl border border-red-500/30 bg-[#0d1322] p-6 text-center">
              <div className="mb-2 text-sm font-semibold text-red-300">
                403 — Access Denied
              </div>
              <p className="mb-4 text-xs text-slate-400">
                Your assigned roles do not have permission to view this page.
              </p>
              <Link
                href="/"
                className="inline-flex rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
              >
                Back to Overview
              </Link>
            </div>
          ) : (
            children
          )}
        </main>
      </div>
    </div>
  );
}
