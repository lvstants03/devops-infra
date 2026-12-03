"use client";

import React, { useEffect, useState } from "react";
import { Edit3, KeyRound, UserPlus, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { apiFetch, UserRole } from "@/lib/api";
import { hasAnyRole } from "@/lib/rbac";
import { useDevOpsStore } from "@/store/useDevOpsStore";

const ROLE_OPTIONS: { value: UserRole; label: string; desc: string }[] = [
  { value: "VIEWER", label: "VIEWER", desc: "Read-only logs, health & DB SELECT" },
  { value: "DEVELOPER", label: "DEVELOPER", desc: "DB read/write & CI/CD deploy" },
  { value: "OPERATOR", label: "OPERATOR", desc: "Containers, IPs, whitelist & CI/CD" },
  { value: "SUPER_ADMIN", label: "SUPER_ADMIN", desc: "Full access & user management" },
];

export default function AdminPage() {
  const currentUser = useDevOpsStore((s) => s.user);
  const isSuperAdmin = hasAnyRole(currentUser, ["SUPER_ADMIN"]);
  const users = useDevOpsStore((s) => s.adminUsers);
  const devices = useDevOpsStore((s) => s.adminDevices);
  const auditLogs = useDevOpsStore((s) => s.auditLogs);
  const loading = useDevOpsStore((s) => s.loading.admin);
  const fetchAdminData = useDevOpsStore((s) => s.fetchAdminData);

  // Create user form
  const [newUsername, setNewUsername] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRoles, setNewRoles] = useState<UserRole[]>(["VIEWER"]);
  const [userMsg, setUserMsg] = useState("");

  // Edit user roles modal
  const [editingUser, setEditingUser] = useState<any | null>(null);
  const [editUserRoles, setEditUserRoles] = useState<UserRole[]>(["VIEWER"]);
  const [editUserActive, setEditUserActive] = useState(true);
  const [editUserMsg, setEditUserMsg] = useState("");

  // Change password form
  const [currentPassword, setCurrentPassword] = useState("");
  const [nextPassword, setNextPassword] = useState("");
  const [passMsg, setPassMsg] = useState("");

  useEffect(() => {
    fetchAdminData(false);
  }, [fetchAdminData]);

  function toggleRoleInList(list: UserRole[], role: UserRole): UserRole[] {
    if (list.includes(role)) {
      return list.length > 1 ? list.filter((r) => r !== role) : list;
    }
    return [...list, role];
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setUserMsg("");
    const res = await apiFetch("/api/admin/users", {
      method: "POST",
      body: JSON.stringify({
        username: newUsername,
        email: newEmail,
        password: newPassword,
        roles: newRoles,
      }),
    });
    if (res.status === "OK") {
      setUserMsg(`Created user '${newUsername}' successfully`);
      setNewUsername("");
      setNewEmail("");
      setNewPassword("");
      setNewRoles(["VIEWER"]);
      fetchAdminData(true);
    } else {
      setUserMsg(res.message || "Failed to create user");
    }
  }

  function openEditUserModal(u: any) {
    const currentRoles: UserRole[] =
      Array.isArray(u.roles) && u.roles.length > 0 ? u.roles : [u.role];
    setEditingUser(u);
    setEditUserRoles(currentRoles);
    setEditUserActive(Boolean(u.is_active));
    setEditUserMsg("");
  }

  async function handleSaveUserRoles(e: React.FormEvent) {
    e.preventDefault();
    if (!editingUser) return;
    setEditUserMsg("");
    const res = await apiFetch(`/api/admin/users/${editingUser.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        roles: editUserRoles,
        isActive: editUserActive,
      }),
    });
    if (res.status === "OK") {
      setEditingUser(null);
      fetchAdminData(true);
    } else {
      setEditUserMsg(res.message || "Failed to update user");
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPassMsg("");
    const res = await apiFetch("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({
        currentPassword,
        newPassword: nextPassword,
      }),
    });
    setPassMsg(res.message || res.status);
    if (res.status === "OK") {
      setCurrentPassword("");
      setNextPassword("");
      fetchAdminData(true);
    }
  }

  async function handleDeviceAction(id: number, action: "approve" | "revoke") {
    await apiFetch(`/api/admin/devices/${id}/${action}`, { method: "POST" });
    fetchAdminData(true);
  }

  return (
    <AppShell
      title="Auth &amp; Audit Logs"
      subtitle="PostgreSQL RBAC user management, bcrypt password security, and server action trail"
      onRefresh={() => fetchAdminData(true)}
      refreshing={Boolean(loading)}
    >
      <div className="mb-6 grid grid-cols-1 gap-6 xl:grid-cols-2">
        {isSuperAdmin && (
        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5">
          <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-white">
            <UserPlus className="h-4 w-4 text-blue-400" />
            <span>Create Operator / Viewer Account</span>
          </div>
          <form onSubmit={handleCreateUser} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              type="text"
              placeholder="Username"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              required
              className="rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 text-xs text-white outline-none"
            />
            <input
              type="email"
              placeholder="Email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              required
              className="rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 text-xs text-white outline-none"
            />
            <input
              type="password"
              placeholder="Password (min 6 chars)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              className="rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 text-xs text-white outline-none sm:col-span-2"
            />
            <div className="space-y-1.5 sm:col-span-2">
              <div className="text-[11px] font-medium text-slate-400">
                Assign Roles (multi-select)
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {ROLE_OPTIONS.map((opt) => {
                  const checked = newRoles.includes(opt.value);
                  return (
                    <label
                      key={opt.value}
                      className={`flex cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors ${
                        checked
                          ? "border-blue-500/50 bg-blue-600/15 text-blue-200"
                          : "border-slate-800 bg-[#090d16] text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setNewRoles((prev) => toggleRoleInList(prev, opt.value))
                        }
                        className="mt-0.5"
                      />
                      <div>
                        <div className="font-semibold">{opt.label}</div>
                        <div className="text-[10px] text-slate-400">{opt.desc}</div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
            <div className="flex items-center justify-between gap-3 sm:col-span-2">
              <span className="text-xs text-slate-400">{userMsg}</span>
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
              >
                Create User
              </button>
            </div>
          </form>
        </div>
        )}

        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5">
          <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-white">
            <KeyRound className="h-4 w-4 text-emerald-400" />
            <span>Change Current Account Password</span>
          </div>
          <form onSubmit={handleChangePassword} className="space-y-3">
            <input
              type="password"
              placeholder="Current password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 text-xs text-white outline-none"
            />
            <input
              type="password"
              placeholder="New password (min 6 chars)"
              value={nextPassword}
              onChange={(e) => setNextPassword(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 text-xs text-white outline-none"
            />
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-400">{passMsg}</span>
              <button
                type="submit"
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Update Password
              </button>
            </div>
          </form>
        </div>
      </div>

      {users.length > 0 && (
        <div className="mb-6 rounded-xl border border-slate-800 bg-[#0d1322] p-5">
          <h2 className="mb-3 text-sm font-semibold text-white">
            Registered Accounts
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                <tr>
                  <th className="py-2 pr-3">Username</th>
                  <th className="py-2 pr-3">Email</th>
                  <th className="py-2 pr-3">Roles</th>
                  <th className="py-2 pr-3">Last Login</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {users.map((u) => {
                  const uRoles: string[] =
                    Array.isArray(u.roles) && u.roles.length > 0 ? u.roles : [u.role];
                  return (
                    <tr key={u.id}>
                      <td className="py-2.5 pr-3 font-semibold text-white">
                        {u.username}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-300">{u.email}</td>
                      <td className="py-2.5 pr-3">
                        <div className="flex flex-wrap gap-1">
                          {uRoles.map((r) => (
                            <span
                              key={r}
                              className="rounded bg-blue-500/15 px-2 py-0.5 text-[11px] font-semibold text-blue-300"
                            >
                              {r}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-400">
                        {u.last_login_at
                          ? String(u.last_login_at).replace("T", " ").slice(0, 19)
                          : "Never"}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            u.is_active
                              ? "bg-emerald-500/15 text-emerald-400"
                              : "bg-red-500/15 text-red-400"
                          }`}
                        >
                          {u.is_active ? "ACTIVE" : "DISABLED"}
                        </span>
                      </td>
                      <td className="py-2.5 text-right">
                        {isSuperAdmin && (
                          <button
                            onClick={() => openEditUserModal(u)}
                            className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                          >
                            <Edit3 className="h-3 w-3" />
                            <span>Edit Roles</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Trusted Devices & Approvals */}
      <div className="mb-6 rounded-xl border border-slate-800 bg-[#0d1322] p-5">
        <h2 className="mb-3 text-sm font-semibold text-white">
          Trusted Devices &amp; 2FA Approvals
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="py-2 pr-3">ID</th>
                <th className="py-2 pr-3">User</th>
                <th className="py-2 pr-3">Device</th>
                <th className="py-2 pr-3">IP / Country</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {devices.map((d) => (
                <tr key={d.id}>
                  <td className="py-2.5 pr-3 font-mono text-slate-400">#{d.id}</td>
                  <td className="py-2.5 pr-3 font-semibold text-white">{d.username}</td>
                  <td className="py-2.5 pr-3 text-slate-300">{d.device_name}</td>
                  <td className="py-2.5 pr-3 font-mono text-slate-400">
                    {d.ip_address} ({d.country})
                  </td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        d.status === "APPROVED"
                          ? "bg-emerald-500/15 text-emerald-400"
                          : d.status === "PENDING"
                          ? "bg-amber-500/15 text-amber-300"
                          : "bg-red-500/15 text-red-400"
                      }`}
                    >
                      {d.status}
                    </span>
                  </td>
                  <td className="py-2.5 text-right">
                    <div className="flex justify-end gap-1.5">
                      {d.status !== "APPROVED" && (
                        <button
                          onClick={() => handleDeviceAction(d.id, "approve")}
                          className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                        >
                          Approve
                        </button>
                      )}
                      {d.status !== "REVOKED" && (
                        <button
                          onClick={() => handleDeviceAction(d.id, "revoke")}
                          className="rounded bg-red-500/15 px-2.5 py-1 text-[11px] font-semibold text-red-300 hover:bg-red-500/25"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5">
        <h2 className="mb-3 text-sm font-semibold text-white">
          Security &amp; Operations Audit Trail
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="py-2 pr-3">Time</th>
                <th className="py-2 pr-3">User</th>
                <th className="py-2 pr-3">Action</th>
                <th className="py-2 pr-3">Target</th>
                <th className="py-2 pr-3">Client IP</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {auditLogs.map((log) => (
                <tr key={log.id}>
                  <td className="whitespace-nowrap py-2 pr-3 font-mono text-[11px] text-slate-400">
                    {String(log.created_at).replace("T", " ").slice(0, 19)}
                  </td>
                  <td className="py-2 pr-3 font-semibold text-white">
                    {log.username}
                  </td>
                  <td className="py-2 pr-3 font-mono text-cyan-300">
                    {log.action}
                  </td>
                  <td className="py-2 pr-3 font-mono text-slate-300">
                    {log.target}
                  </td>
                  <td className="py-2 pr-3 font-mono text-slate-400">
                    {log.client_ip || "-"}
                  </td>
                  <td className="py-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        log.status === "SUCCESS"
                          ? "bg-emerald-500/15 text-emerald-400"
                          : "bg-red-500/15 text-red-400"
                      }`}
                    >
                      {log.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 sm:p-4">
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-700 bg-[#0d1322] p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">
                Edit Permissions: {editingUser.username}
              </h3>
              <button
                onClick={() => setEditingUser(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveUserRoles} className="space-y-3 text-xs">
              <div className="space-y-2">
                {ROLE_OPTIONS.map((opt) => {
                  const checked = editUserRoles.includes(opt.value);
                  return (
                    <label
                      key={opt.value}
                      className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 transition-colors ${
                        checked
                          ? "border-blue-500/50 bg-blue-600/15 text-blue-200"
                          : "border-slate-800 bg-[#090d16] text-slate-300"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setEditUserRoles((prev) =>
                            toggleRoleInList(prev, opt.value)
                          )
                        }
                        className="mt-0.5"
                      />
                      <div>
                        <div className="font-semibold">{opt.label}</div>
                        <div className="text-[10px] text-slate-400">{opt.desc}</div>
                      </div>
                    </label>
                  );
                })}
              </div>

              <label className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#090d16] px-3 py-2 text-slate-200">
                <input
                  type="checkbox"
                  checked={editUserActive}
                  onChange={(e) => setEditUserActive(e.target.checked)}
                />
                <span>Account Active</span>
              </label>

              {editUserMsg && (
                <div className="text-xs text-red-400">{editUserMsg}</div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-blue-600 px-4 py-1.5 font-semibold text-white hover:bg-blue-500"
                >
                  Save Permissions
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
