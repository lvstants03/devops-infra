"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Database,
  Edit3,
  Play,
  Search,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import {
  DiagramRelation,
  DiagramTable,
  ErDiagramViewer,
} from "@/components/ErDiagramViewer";
import { apiFetch } from "@/lib/api";

interface DbTarget {
  id: string;
  label: string;
  database: string;
  host: string;
  canWrite: boolean;
  connected: boolean;
}

interface TableSummary {
  name: string;
  row_count: string | number;
  size_pretty: string;
}

interface ColumnInfo {
  column_name: string;
  data_type: string;
  is_nullable: string;
  column_default: string | null;
  is_primary_key: boolean;
}

function formatCellValue(val: any): string {
  if (val === null || val === undefined) return "NULL";
  if (typeof val === "object") return JSON.stringify(val);
  const str = String(val);
  return str.length > 80 ? str.slice(0, 80) + "..." : str;
}

export default function DatabasePage() {
  const [targets, setTargets] = useState<DbTarget[]>([]);
  const [selectedTarget, setSelectedTarget] = useState<string>("");
  const [tables, setTables] = useState<TableSummary[]>([]);
  const [selectedTable, setSelectedTable] = useState<string>("");
  const [tableFilter, setTableFilter] = useState("");
  const [canWrite, setCanWrite] = useState(false);
  const [loading, setLoading] = useState(false);

  // Active tab
  const [tab, setTab] = useState<"data" | "schema" | "sql" | "diagram">("data");

  // ER Diagram state
  const [diagramTables, setDiagramTables] = useState<DiagramTable[]>([]);
  const [diagramRelations, setDiagramRelations] = useState<DiagramRelation[]>([]);
  const [diagramLoading, setDiagramLoading] = useState(false);

  // Table data & schema
  const [columns, setColumns] = useState<ColumnInfo[]>([]);
  const [primaryKeys, setPrimaryKeys] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, any>[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [sortCol, setSortCol] = useState("");
  const [sortDir, setSortDir] = useState<"ASC" | "DESC">("DESC");
  const [dataError, setDataError] = useState("");

  // Edit row modal
  const [editingRow, setEditingRow] = useState<Record<string, any> | null>(null);
  const [editDraft, setEditDraft] = useState<Record<string, string>>({});
  const [savingRow, setSavingRow] = useState(false);

  // Truncate modal
  const [showTruncateModal, setShowTruncateModal] = useState(false);
  const [truncateConfirmText, setTruncateConfirmText] = useState("");
  const [truncateCascade, setTruncateCascade] = useState(false);
  const [truncateError, setTruncateError] = useState("");

  // SQL Console
  const [sqlText, setSqlText] = useState("");
  const [sqlRunning, setSqlRunning] = useState(false);
  const [sqlError, setSqlError] = useState("");
  const [sqlConfirmPrompt, setSqlConfirmPrompt] = useState("");
  const [sqlResult, setSqlResult] = useState<{
    command: string;
    rowCount: number;
    fields: string[];
    rows: Record<string, any>[];
    truncated: boolean;
    durationMs: number;
  } | null>(null);

  const loadTargets = useCallback(async () => {
    const res = await apiFetch("/api/db/targets").catch(() => null);
    if (res?.status === "OK") {
      setTargets(res.targets || []);
      setSelectedTarget((prev) => prev || res.targets?.[0]?.id || "");
    }
  }, []);

  const loadTables = useCallback(async (targetId: string) => {
    if (!targetId) return;
    setLoading(true);
    setDataError("");
    try {
      const res = await apiFetch(`/api/db/${targetId}/tables`);
      if (res?.status === "OK") {
        setTables(res.tables || []);
        setCanWrite(Boolean(res.canWrite));
        setSelectedTable((prev) => {
          if (prev && (res.tables || []).some((t: TableSummary) => t.name === prev)) {
            return prev;
          }
          return res.tables?.[0]?.name || "";
        });
      } else {
        setTables([]);
        setDataError(res?.message || "Failed to load tables");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const loadTableData = useCallback(async () => {
    if (!selectedTarget || !selectedTable) return;
    setLoading(true);
    setDataError("");
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: "25",
        search,
        sortCol,
        sortDir,
      });
      const res = await apiFetch(`/api/db/${selectedTarget}/tables/${selectedTable}?${qs.toString()}`);
      if (res?.status === "OK") {
        setColumns(res.columns || []);
        setPrimaryKeys(res.primaryKeys || []);
        setRows(res.rows || []);
        setTotalCount(res.totalCount || 0);
        setCanWrite(Boolean(res.canWrite));
      } else {
        setDataError(res?.message || "Failed to load table data");
      }
    } finally {
      setLoading(false);
    }
  }, [selectedTarget, selectedTable, page, search, sortCol, sortDir]);

  const loadDiagram = useCallback(async (targetId: string) => {
    if (!targetId) return;
    setDiagramLoading(true);
    try {
      const res = await apiFetch(`/api/db/${targetId}/diagram`);
      if (res?.status === "OK") {
        setDiagramTables(res.tables || []);
        setDiagramRelations(res.relations || []);
      }
    } finally {
      setDiagramLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTargets();
  }, [loadTargets]);

  useEffect(() => {
    if (selectedTarget) {
      setSelectedTable("");
      setPage(1);
      setSearch("");
      setSortCol("");
      setDiagramTables([]);
      setDiagramRelations([]);
      loadTables(selectedTarget);
    }
  }, [selectedTarget, loadTables]);

  useEffect(() => {
    if (tab === "diagram" && selectedTarget && diagramTables.length === 0) {
      loadDiagram(selectedTarget);
    }
  }, [tab, selectedTarget, diagramTables.length, loadDiagram]);

  useEffect(() => {
    if (selectedTarget && selectedTable) {
      loadTableData();
    }
  }, [selectedTarget, selectedTable, loadTableData]);

  function getRowPk(row: Record<string, any>): Record<string, any> | null {
    if (primaryKeys.length === 0) return null;
    const pk: Record<string, any> = {};
    for (const k of primaryKeys) {
      pk[k] = row[k];
    }
    return pk;
  }

  function openEditModal(row: Record<string, any>) {
    const draft: Record<string, string> = {};
    for (const col of columns) {
      const val = row[col.column_name];
      if (val === null || val === undefined) {
        draft[col.column_name] = "";
      } else if (typeof val === "object") {
        draft[col.column_name] = JSON.stringify(val);
      } else {
        draft[col.column_name] = String(val);
      }
    }
    setEditingRow(row);
    setEditDraft(draft);
  }

  async function handleSaveRow(e: React.FormEvent) {
    e.preventDefault();
    if (!editingRow) return;
    const pk = getRowPk(editingRow);
    if (!pk) return;

    const updates: Record<string, any> = {};
    for (const col of columns) {
      if (col.is_primary_key) continue;
      const orig = editingRow[col.column_name];
      const origStr =
        orig === null || orig === undefined
          ? ""
          : typeof orig === "object"
          ? JSON.stringify(orig)
          : String(orig);
      if (editDraft[col.column_name] !== origStr) {
        updates[col.column_name] =
          editDraft[col.column_name] === "" && col.is_nullable === "YES"
            ? null
            : editDraft[col.column_name];
      }
    }
    if (Object.keys(updates).length === 0) {
      setEditingRow(null);
      return;
    }

    setSavingRow(true);
    try {
      const res = await apiFetch(`/api/db/${selectedTarget}/tables/${selectedTable}/row`, {
        method: "PATCH",
        body: JSON.stringify({ pk, updates }),
      });
      if (res?.status === "OK") {
        setEditingRow(null);
        loadTableData();
      } else {
        setDataError(res?.message || "Update failed");
      }
    } finally {
      setSavingRow(false);
    }
  }

  async function handleDeleteRow(row: Record<string, any>) {
    const pk = getRowPk(row);
    if (!pk) return;
    const pkLabel = Object.entries(pk)
      .map(([k, v]) => `${k}=${v}`)
      .join(", ");
    if (!confirm(`Delete row (${pkLabel}) from ${selectedTable}?`)) return;

    const res = await apiFetch(`/api/db/${selectedTarget}/tables/${selectedTable}/row`, {
      method: "DELETE",
      body: JSON.stringify({ pk }),
    });
    if (res?.status === "OK") {
      loadTableData();
      loadTables(selectedTarget);
    } else {
      setDataError(res?.message || "Delete failed");
    }
  }

  async function handleTruncate(e: React.FormEvent) {
    e.preventDefault();
    setTruncateError("");
    const res = await apiFetch(`/api/db/${selectedTarget}/tables/${selectedTable}/truncate`, {
      method: "POST",
      body: JSON.stringify({
        confirmTable: truncateConfirmText.trim(),
        cascade: truncateCascade,
      }),
    });
    if (res?.status === "OK") {
      setShowTruncateModal(false);
      setTruncateConfirmText("");
      setTruncateCascade(false);
      loadTableData();
      loadTables(selectedTarget);
    } else {
      setTruncateError(res?.message || "Truncate failed");
    }
  }

  async function handleRunSql(confirmDangerous = false) {
    if (!selectedTarget || !sqlText.trim()) return;
    setSqlRunning(true);
    setSqlError("");
    setSqlConfirmPrompt("");
    try {
      const res = await apiFetch(`/api/db/${selectedTarget}/query`, {
        method: "POST",
        body: JSON.stringify({ sql: sqlText, confirmDangerous }),
      });
      if (res?.status === "OK") {
        setSqlResult(res);
        loadTables(selectedTarget);
        if (selectedTable) loadTableData();
      } else if (res?.status === "CONFIRM_REQUIRED") {
        setSqlConfirmPrompt(res.message || "Confirm dangerous query?");
      } else {
        setSqlError(res?.message || "Query execution failed");
      }
    } finally {
      setSqlRunning(false);
    }
  }

  const filteredTables = tables.filter((t) =>
    t.name.toLowerCase().includes(tableFilter.toLowerCase())
  );
  const totalPages = Math.max(1, Math.ceil(totalCount / 25));

  return (
    <AppShell
      title="Database Explorer"
      subtitle="Inspect tables, run guarded SQL queries, and manage project data"
      onRefresh={() => {
        loadTargets();
        if (selectedTarget) loadTables(selectedTarget);
        if (selectedTarget && selectedTable) loadTableData();
      }}
      refreshing={loading}
    >
      {/* DB Target Selector */}
      <div className="mb-5 flex flex-wrap items-center gap-2">
        {targets.map((t) => {
          const active = t.id === selectedTarget;
          return (
            <button
              key={t.id}
              onClick={() => setSelectedTarget(t.id)}
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                active
                  ? "border-blue-500/50 bg-blue-600/15 text-blue-300"
                  : "border-slate-800 bg-[#0d1322] text-slate-300 hover:border-slate-700 hover:text-white"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  t.connected ? "bg-emerald-400" : "bg-red-400"
                }`}
              />
              <Database className="h-3.5 w-3.5" />
              <span>{t.label}</span>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] ${
                  t.canWrite
                    ? "bg-amber-500/15 text-amber-300"
                    : "bg-slate-800 text-slate-400"
                }`}
              >
                {t.canWrite ? "RW" : "RO"}
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Tables Sidebar */}
        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-4 xl:col-span-3">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Tables ({tables.length})
            </h2>
          </div>

          <div className="relative mb-3">
            <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={tableFilter}
              onChange={(e) => setTableFilter(e.target.value)}
              placeholder="Filter tables..."
              className="w-full rounded-lg border border-slate-700 bg-[#090d16] py-1.5 pr-3 pl-8 text-xs text-white outline-none"
            />
          </div>

          {/* Mobile dropdown */}
          <div className="mb-2 xl:hidden">
            <select
              value={selectedTable}
              onChange={(e) => {
                setSelectedTable(e.target.value);
                setPage(1);
                setSortCol("");
              }}
              className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 text-xs text-white outline-none"
            >
              {filteredTables.map((t) => (
                <option key={t.name} value={t.name}>
                  {t.name} ({t.row_count} rows · {t.size_pretty})
                </option>
              ))}
            </select>
          </div>

          {/* Desktop list */}
          <div className="hidden max-h-[520px] space-y-1 overflow-y-auto xl:block">
            {filteredTables.map((t) => {
              const active = t.name === selectedTable;
              return (
                <button
                  key={t.name}
                  onClick={() => {
                    setSelectedTable(t.name);
                    setPage(1);
                    setSortCol("");
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                    active
                      ? "bg-blue-600/15 text-blue-300 ring-1 ring-inset ring-blue-500/30"
                      : "text-slate-300 hover:bg-slate-800/60"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Table2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span className="truncate font-mono">{t.name}</span>
                  </span>
                  <span className="ml-2 shrink-0 text-[10px] text-slate-500">
                    {t.row_count}
                  </span>
                </button>
              );
            })}
            {filteredTables.length === 0 && (
              <div className="py-4 text-center text-xs text-slate-500">No tables found</div>
            )}
          </div>
        </div>

        {/* Main Workspace */}
        <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-4 xl:col-span-9">
          {/* Tabs + Actions */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setTab("data")}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                  tab === "data"
                    ? "bg-blue-600 text-white"
                    : "bg-slate-800/70 text-slate-300 hover:text-white"
                }`}
              >
                Data {selectedTable ? `(${selectedTable})` : ""}
              </button>
              <button
                onClick={() => setTab("schema")}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                  tab === "schema"
                    ? "bg-blue-600 text-white"
                    : "bg-slate-800/70 text-slate-300 hover:text-white"
                }`}
              >
                Schema ({columns.length})
              </button>
              <button
                onClick={() => {
                  setTab("sql");
                  if (!sqlText && selectedTable) {
                    setSqlText(`SELECT * FROM "${selectedTable}" LIMIT 50;`);
                  }
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                  tab === "sql"
                    ? "bg-blue-600 text-white"
                    : "bg-slate-800/70 text-slate-300 hover:text-white"
                }`}
              >
                SQL Console
              </button>
              <button
                onClick={() => {
                  setTab("diagram");
                  if (selectedTarget && diagramTables.length === 0) {
                    loadDiagram(selectedTarget);
                  }
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                  tab === "diagram"
                    ? "bg-blue-600 text-white"
                    : "bg-slate-800/70 text-slate-300 hover:text-white"
                }`}
              >
                ER Diagram
              </button>
            </div>

            {canWrite && selectedTable && tab === "data" && (
              <button
                onClick={() => {
                  setTruncateConfirmText("");
                  setTruncateError("");
                  setShowTruncateModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Truncate Table</span>
              </button>
            )}
          </div>

          {dataError && (
            <div className="mb-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {dataError}
            </div>
          )}

          {/* Tab 1: Data Grid */}
          {tab === "data" && (
            <>
              <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative w-full sm:w-72">
                  <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-500" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Search across columns..."
                    className="w-full rounded-lg border border-slate-700 bg-[#090d16] py-1.5 pr-3 pl-8 text-xs text-white outline-none"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-xs text-slate-400 sm:justify-end">
                  <span>
                    Total: <strong className="text-slate-200">{totalCount}</strong>
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="rounded border border-slate-700 p-1 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <span className="px-2">
                      {page} / {totalPages}
                    </span>
                    <button
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="rounded border border-slate-700 p-1 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-800">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead className="border-b border-slate-800 bg-[#090d16] text-[11px] text-slate-400">
                    <tr>
                      {columns.map((col) => (
                        <th
                          key={col.column_name}
                          onClick={() => {
                            if (sortCol === col.column_name) {
                              setSortDir((d) => (d === "ASC" ? "DESC" : "ASC"));
                            } else {
                              setSortCol(col.column_name);
                              setSortDir("ASC");
                            }
                          }}
                          className="cursor-pointer px-3 py-2.5 font-mono hover:text-white"
                        >
                          {col.column_name}
                          {col.is_primary_key && (
                            <span className="ml-1 text-[9px] text-amber-400">PK</span>
                          )}
                        </th>
                      ))}
                      {canWrite && primaryKeys.length > 0 && (
                        <th className="px-3 py-2.5 text-right">Actions</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {rows.map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-800/30">
                        {columns.map((col) => (
                          <td
                            key={col.column_name}
                            className="max-w-[240px] truncate px-3 py-2 font-mono text-[11px] text-slate-300"
                            title={
                              row[col.column_name] === null
                                ? "NULL"
                                : String(
                                    typeof row[col.column_name] === "object"
                                      ? JSON.stringify(row[col.column_name])
                                      : row[col.column_name]
                                  )
                            }
                          >
                            {row[col.column_name] === null ? (
                              <span className="italic text-slate-500">NULL</span>
                            ) : (
                              formatCellValue(row[col.column_name])
                            )}
                          </td>
                        ))}
                        {canWrite && primaryKeys.length > 0 && (
                          <td className="whitespace-nowrap px-3 py-2 text-right">
                            <button
                              onClick={() => openEditModal(row)}
                              className="mr-1.5 rounded bg-slate-800 p-1 text-slate-300 hover:text-white"
                              title="Edit row"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteRow(row)}
                              className="rounded bg-red-500/15 p-1 text-red-300 hover:bg-red-500/25"
                              title="Delete row"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                    {rows.length === 0 && (
                      <tr>
                        <td
                          colSpan={columns.length + 1}
                          className="px-3 py-6 text-center text-slate-500"
                        >
                          No rows found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* Tab 2: Schema */}
          {tab === "schema" && (
            <div className="overflow-x-auto rounded-lg border border-slate-800">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead className="border-b border-slate-800 bg-[#090d16] text-[11px] uppercase text-slate-400">
                  <tr>
                    <th className="px-3 py-2.5">Column</th>
                    <th className="px-3 py-2.5">Type</th>
                    <th className="px-3 py-2.5">Key</th>
                    <th className="px-3 py-2.5">Nullable</th>
                    <th className="px-3 py-2.5">Default</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {columns.map((c) => (
                    <tr key={c.column_name}>
                      <td className="px-3 py-2 font-mono font-medium text-white">
                        {c.column_name}
                      </td>
                      <td className="px-3 py-2 font-mono text-cyan-300">{c.data_type}</td>
                      <td className="px-3 py-2">
                        {c.is_primary_key ? (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                            PK
                          </span>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td className="px-3 py-2 text-slate-400">{c.is_nullable}</td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-400">
                        {c.column_default || "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Tab 3: SQL Console */}
          {tab === "sql" && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {selectedTable && (
                  <>
                    <button
                      onClick={() =>
                        setSqlText(`SELECT * FROM "${selectedTable}" LIMIT 50;`)
                      }
                      className="rounded border border-slate-700 bg-slate-800/60 px-2.5 py-1 text-[11px] text-slate-300 hover:text-white"
                    >
                      SELECT 50
                    </button>
                    {canWrite && (
                      <>
                        <button
                          onClick={() =>
                            setSqlText(
                              `UPDATE "${selectedTable}" SET column_name = 'value' WHERE id = 1;`
                            )
                          }
                          className="rounded border border-slate-700 bg-slate-800/60 px-2.5 py-1 text-[11px] text-slate-300 hover:text-white"
                        >
                          UPDATE template
                        </button>
                        <button
                          onClick={() =>
                            setSqlText(
                              `DELETE FROM "${selectedTable}" WHERE id = 1;`
                            )
                          }
                          className="rounded border border-slate-700 bg-slate-800/60 px-2.5 py-1 text-[11px] text-slate-300 hover:text-white"
                        >
                          DELETE template
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>

              <textarea
                rows={5}
                value={sqlText}
                onChange={(e) => setSqlText(e.target.value)}
                placeholder="Write a single PostgreSQL query (SELECT, UPDATE, DELETE, ...)"
                className="w-full rounded-lg border border-slate-700 bg-[#050811] p-3 font-mono text-xs text-white outline-none focus:border-blue-500"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-400">
                  {canWrite
                    ? "Permitted: SELECT, INSERT, UPDATE, DELETE, TRUNCATE (5s timeout, max 200 rows)."
                    : "Read-only role: SELECT / WITH / EXPLAIN only."}
                </span>
                <button
                  disabled={sqlRunning}
                  onClick={() => handleRunSql(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{sqlRunning ? "Running..." : "Run Query"}</span>
                </button>
              </div>

              {sqlConfirmPrompt && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                    <span>{sqlConfirmPrompt}</span>
                  </div>
                  <button
                    onClick={() => handleRunSql(true)}
                    className="rounded bg-amber-600 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-500"
                  >
                    Confirm &amp; Execute
                  </button>
                </div>
              )}

              {sqlError && (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 font-mono text-xs text-red-300">
                  {sqlError}
                </div>
              )}

              {sqlResult && (
                <div className="space-y-2">
                  <div className="text-xs text-slate-400">
                    Command: <strong className="text-white">{sqlResult.command}</strong> ·
                    Rows: <strong className="text-emerald-400">{sqlResult.rowCount}</strong> ·
                    Time: <strong className="text-cyan-300">{sqlResult.durationMs}ms</strong>
                    {sqlResult.truncated && (
                      <span className="ml-2 text-amber-300">(showing first 200 rows)</span>
                    )}
                  </div>
                  {sqlResult.fields.length > 0 && (
                    <div className="overflow-x-auto rounded-lg border border-slate-800">
                      <table className="w-full min-w-[520px] text-left text-xs">
                        <thead className="border-b border-slate-800 bg-[#090d16] text-[11px] text-slate-400">
                          <tr>
                            {sqlResult.fields.map((f) => (
                              <th key={f} className="px-3 py-2 font-mono">
                                {f}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {sqlResult.rows.map((r, i) => (
                            <tr key={i}>
                              {sqlResult.fields.map((f) => (
                                <td
                                  key={f}
                                  className="max-w-[240px] truncate px-3 py-2 font-mono text-[11px] text-slate-300"
                                >
                                  {r[f] === null ? (
                                    <span className="italic text-slate-500">NULL</span>
                                  ) : (
                                    formatCellValue(r[f])
                                  )}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Tab 4: ER Diagram */}
          {tab === "diagram" && (
            diagramLoading ? (
              <div className="rounded-lg border border-slate-800 bg-[#050811] p-8 text-center text-xs text-slate-400">
                Loading ER Diagram...
              </div>
            ) : (
              <ErDiagramViewer
                tables={diagramTables}
                relations={diagramRelations}
                onOpenTable={(tableName) => {
                  setSelectedTable(tableName);
                  setPage(1);
                  setSortCol("");
                  setTab("data");
                }}
              />
            )
          )}
        </div>
      </div>

      {/* Edit Row Modal */}
      {editingRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 sm:p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-700 bg-[#0d1322] p-4 sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">
                Edit Row in {selectedTable}
              </h3>
              <button
                onClick={() => setEditingRow(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveRow} className="space-y-3 text-xs">
              {columns.map((col) => (
                <div key={col.column_name}>
                  <label className="mb-1 flex items-center justify-between text-slate-400">
                    <span className="font-mono text-slate-200">{col.column_name}</span>
                    <span className="text-[10px]">
                      {col.data_type}
                      {col.is_primary_key ? " · PK" : ""}
                    </span>
                  </label>
                  <input
                    disabled={col.is_primary_key}
                    value={editDraft[col.column_name] ?? ""}
                    onChange={(e) =>
                      setEditDraft((prev) => ({
                        ...prev,
                        [col.column_name]: e.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-1.5 font-mono text-white outline-none disabled:opacity-50"
                  />
                </div>
              ))}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingRow(null)}
                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRow}
                  className="rounded-lg bg-blue-600 px-4 py-1.5 font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  {savingRow ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Truncate Modal */}
      {showTruncateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 sm:p-4">
          <div className="w-full max-w-md rounded-2xl border border-red-500/30 bg-[#0d1322] p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-red-300">
                Truncate Table: {selectedTable}
              </h3>
              <button
                onClick={() => setShowTruncateModal(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mb-3 text-xs text-slate-300">
              This will permanently delete <strong>all rows</strong> in{" "}
              <code className="text-cyan-300">{selectedTable}</code> and reset identity sequences.
            </p>
            <form onSubmit={handleTruncate} className="space-y-3 text-xs">
              <input
                type="text"
                required
                placeholder={`Type "${selectedTable}" to confirm`}
                value={truncateConfirmText}
                onChange={(e) => setTruncateConfirmText(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 font-mono text-white outline-none"
              />
              <label className="flex items-center gap-2 text-slate-300">
                <input
                  type="checkbox"
                  checked={truncateCascade}
                  onChange={(e) => setTruncateCascade(e.target.checked)}
                />
                <span>CASCADE (also truncate referencing foreign-key tables)</span>
              </label>
              {truncateError && (
                <div className="text-xs text-red-400">{truncateError}</div>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowTruncateModal(false)}
                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-red-600 px-4 py-1.5 font-semibold text-white hover:bg-red-500"
                >
                  Truncate Now
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
