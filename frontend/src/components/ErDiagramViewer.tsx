"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Maximize2,
  Minimize2,
  RotateCcw,
  Scan,
  Search,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

export interface DiagramColumn {
  column_name: string;
  data_type: string;
  is_nullable: string;
  is_pk: boolean;
  is_fk: boolean;
}

export interface DiagramTable {
  name: string;
  columns: DiagramColumn[];
}

export interface DiagramRelation {
  constraint_name: string;
  from_table: string;
  from_column: string;
  to_table: string;
  to_column: string;
}

interface ErDiagramViewerProps {
  tables: DiagramTable[];
  relations: DiagramRelation[];
  onOpenTable?: (tableName: string) => void;
}

const CARD_WIDTH = 248;
const HEADER_HEIGHT = 36;
const ROW_HEIGHT = 24;
const GAP_X = 64;
const GAP_Y = 48;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2.0;

function getVisibleColumns(table: DiagramTable, keysOnly: boolean): DiagramColumn[] {
  if (!keysOnly) return table.columns;
  const keys = table.columns.filter((c) => c.is_pk || c.is_fk);
  return keys.length > 0 ? keys : table.columns.slice(0, 2);
}

function computeInitialPositions(tables: DiagramTable[], keysOnly: boolean) {
  const cols = Math.max(1, Math.min(4, Math.ceil(Math.sqrt(tables.length || 1))));
  const colHeights = new Array(cols).fill(28);
  const positions: Record<string, { x: number; y: number }> = {};

  tables.forEach((t, idx) => {
    const colIdx = idx % cols;
    const visCols = getVisibleColumns(t, keysOnly);
    const cardHeight = HEADER_HEIGHT + Math.max(1, visCols.length) * ROW_HEIGHT + 12;
    positions[t.name] = {
      x: 28 + colIdx * (CARD_WIDTH + GAP_X),
      y: colHeights[colIdx],
    };
    colHeights[colIdx] += cardHeight + GAP_Y;
  });

  return positions;
}

export function ErDiagramViewer({
  tables,
  relations,
  onOpenTable,
}: ErDiagramViewerProps) {
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({});
  const [zoom, setZoom] = useState(1);
  const [keysOnly, setKeysOnly] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [tableSearch, setTableSearch] = useState("");
  const [hoveredTable, setHoveredTable] = useState<string | null>(null);
  const [hoveredRelation, setHoveredRelation] = useState<DiagramRelation | null>(null);
  const [spacePressed, setSpacePressed] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [copiedMermaid, setCopiedMermaid] = useState(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  const draggingCardRef = useRef<{
    table: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const panningRef = useRef<{
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);

  useEffect(() => {
    setPositions(computeInitialPositions(tables, keysOnly));
  }, [tables, keysOnly]);

  const relatedTables = useMemo(() => {
    const set = new Set<string>();
    if (hoveredTable) {
      set.add(hoveredTable);
      for (const r of relations) {
        if (r.from_table === hoveredTable) set.add(r.to_table);
        if (r.to_table === hoveredTable) set.add(r.from_table);
      }
    }
    if (hoveredRelation) {
      set.add(hoveredRelation.from_table);
      set.add(hoveredRelation.to_table);
    }
    return set;
  }, [hoveredTable, hoveredRelation, relations]);

  const canvasBounds = useMemo(() => {
    let maxX = 900;
    let maxY = 560;
    for (const t of tables) {
      const pos = positions[t.name];
      if (!pos) continue;
      const visCols = getVisibleColumns(t, keysOnly);
      const h = HEADER_HEIGHT + Math.max(1, visCols.length) * ROW_HEIGHT + 12;
      maxX = Math.max(maxX, pos.x + CARD_WIDTH + 80);
      maxY = Math.max(maxY, pos.y + h + 80);
    }
    return { width: maxX, height: maxY };
  }, [tables, positions, keysOnly]);

  const applyZoomAtPoint = useCallback(
    (nextZoomRaw: number, clientX?: number, clientY?: number) => {
      const nextZoom = Math.min(
        MAX_ZOOM,
        Math.max(MIN_ZOOM, Number(nextZoomRaw.toFixed(2)))
      );
      const vp = viewportRef.current;
      const prevZoom = zoomRef.current;
      if (!vp || nextZoom === prevZoom) {
        setZoom(nextZoom);
        return;
      }

      const rect = vp.getBoundingClientRect();
      const offsetX = clientX !== undefined ? clientX - rect.left : rect.width / 2;
      const offsetY = clientY !== undefined ? clientY - rect.top : rect.height / 2;

      const worldX = (vp.scrollLeft + offsetX) / prevZoom;
      const worldY = (vp.scrollTop + offsetY) / prevZoom;

      setZoom(nextZoom);
      requestAnimationFrame(() => {
        if (!viewportRef.current) return;
        viewportRef.current.scrollLeft = Math.max(0, worldX * nextZoom - offsetX);
        viewportRef.current.scrollTop = Math.max(0, worldY * nextZoom - offsetY);
      });
    },
    []
  );

  const handleFitToScreen = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const fitX = (vp.clientWidth - 24) / canvasBounds.width;
    const fitY = (vp.clientHeight - 24) / canvasBounds.height;
    const nextZoom = Math.min(1.1, Math.max(MIN_ZOOM, Number(Math.min(fitX, fitY).toFixed(2))));
    setZoom(nextZoom);
    vp.scrollTo({ left: 0, top: 0, behavior: "smooth" });
  }, [canvasBounds]);

  // Ctrl/Cmd + Wheel zoom around cursor
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    function onWheel(e: WheelEvent) {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      applyZoomAtPoint(zoomRef.current + delta, e.clientX, e.clientY);
    }
    vp.addEventListener("wheel", onWheel, { passive: false });
    return () => vp.removeEventListener("wheel", onWheel);
  }, [applyZoomAtPoint]);

  // Keyboard shortcuts: Ctrl+=/Ctrl+-/Ctrl+0, Space pan, Esc exit fullscreen
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const targetTag = (e.target as HTMLElement)?.tagName;
      const isTyping = targetTag === "INPUT" || targetTag === "TEXTAREA";

      if (e.key === "Escape" && isFullscreen) {
        setIsFullscreen(false);
        return;
      }
      if (e.code === "Space" && !isTyping) {
        setSpacePressed(true);
      }
      if (e.ctrlKey || e.metaKey) {
        if (e.key === "=" || e.key === "+") {
          e.preventDefault();
          applyZoomAtPoint(zoomRef.current + 0.1);
        } else if (e.key === "-") {
          e.preventDefault();
          applyZoomAtPoint(zoomRef.current - 0.1);
        } else if (e.key === "0") {
          e.preventDefault();
          applyZoomAtPoint(1);
        }
      }
    }
    function onKeyUp(e: KeyboardEvent) {
      if (e.code === "Space") {
        setSpacePressed(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [isFullscreen, applyZoomAtPoint]);

  function startCanvasPan(e: React.PointerEvent) {
    const vp = viewportRef.current;
    if (!vp) return;
    vp.setPointerCapture(e.pointerId);
    setIsPanning(true);
    panningRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: vp.scrollLeft,
      scrollTop: vp.scrollTop,
    };
  }

  function handleViewportPointerDown(e: React.PointerEvent) {
    const isMiddleClick = e.button === 1;
    const clickedCard = (e.target as HTMLElement).closest("[data-erd-card]");
    if (isMiddleClick || spacePressed || !clickedCard) {
      if ((e.target as HTMLElement).closest("button")) return;
      e.preventDefault();
      startCanvasPan(e);
    }
  }

  function handleViewportPointerMove(e: React.PointerEvent) {
    if (panningRef.current && viewportRef.current) {
      const dx = e.clientX - panningRef.current.startX;
      const dy = e.clientY - panningRef.current.startY;
      viewportRef.current.scrollLeft = panningRef.current.scrollLeft - dx;
      viewportRef.current.scrollTop = panningRef.current.scrollTop - dy;
      return;
    }

    const drag = draggingCardRef.current;
    if (!drag) return;
    const dx = (e.clientX - drag.startX) / zoom;
    const dy = (e.clientY - drag.startY) / zoom;
    setPositions((prev) => ({
      ...prev,
      [drag.table]: {
        x: Math.max(12, Math.round(drag.origX + dx)),
        y: Math.max(12, Math.round(drag.origY + dy)),
      },
    }));
  }

  function handleViewportPointerUp() {
    panningRef.current = null;
    draggingCardRef.current = null;
    setIsPanning(false);
  }

  function handleCardPointerDown(e: React.PointerEvent, tableName: string) {
    if (spacePressed || e.button === 1) return;
    if ((e.target as HTMLElement).closest("button")) return;
    e.stopPropagation();
    const pos = positions[tableName];
    if (!pos) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingCardRef.current = {
      table: tableName,
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
    };
  }

  function focusTableByName(name: string) {
    const vp = viewportRef.current;
    const pos = positions[name];
    if (!vp || !pos) return;
    setHoveredTable(name);
    vp.scrollTo({
      left: Math.max(0, pos.x * zoom - vp.clientWidth / 2 + (CARD_WIDTH * zoom) / 2),
      top: Math.max(0, pos.y * zoom - vp.clientHeight / 3),
      behavior: "smooth",
    });
  }

  function buildMermaidErd(): string {
    const lines: string[] = ["erDiagram"];
    for (const r of relations) {
      lines.push(`  ${r.to_table} ||--o{ ${r.from_table} : "${r.from_column}"`);
    }
    for (const t of tables) {
      lines.push(`  ${t.name} {`);
      for (const c of t.columns) {
        const cleanType = c.data_type.replace(/\s+/g, "_");
        const keyTag = c.is_pk ? " PK" : c.is_fk ? " FK" : "";
        lines.push(`    ${cleanType} ${c.column_name}${keyTag}`);
      }
      lines.push("  }");
    }
    return lines.join("\n");
  }

  async function handleCopyMermaid() {
    await navigator.clipboard.writeText(buildMermaidErd());
    setCopiedMermaid(true);
    setTimeout(() => setCopiedMermaid(false), 1800);
  }

  if (tables.length === 0) {
    return (
      <div className="rounded-lg border border-slate-800 bg-[#050811] p-8 text-center text-xs text-slate-500">
        No tables available to render ER Diagram.
      </div>
    );
  }

  const matchedSearchTable = tableSearch.trim()
    ? tables.find((t) =>
        t.name.toLowerCase().includes(tableSearch.trim().toLowerCase())
      )?.name
    : undefined;

  return (
    <div
      className={
        isFullscreen
          ? "fixed inset-0 z-50 flex flex-col gap-3 bg-[#090d16] p-3 sm:p-5"
          : "space-y-3"
      }
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
          <span>
            <strong className="text-slate-200">{tables.length}</strong> tables ·{" "}
            <strong className="text-cyan-300">{relations.length}</strong> FK
          </span>
          <span className="hidden text-slate-500 sm:inline">
            · Ctrl+Scroll: Zoom · Drag nền / Space+Drag: Di chuyển
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Quick Find Table */}
          <div className="relative">
            <Search className="pointer-events-none absolute top-1.5 left-2 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={tableSearch}
              onChange={(e) => setTableSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && matchedSearchTable) {
                  focusTableByName(matchedSearchTable);
                }
              }}
              placeholder="Find table..."
              className="w-32 rounded border border-slate-700 bg-[#090d16] py-1 pr-2 pl-7 text-[11px] text-white outline-none focus:border-cyan-500 sm:w-40"
            />
          </div>

          {/* Keys Only Toggle */}
          <button
            onClick={() => setKeysOnly((v) => !v)}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] transition-colors ${
              keysOnly
                ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                : "border-slate-700 bg-slate-800/80 text-slate-300 hover:bg-slate-700"
            }`}
            title="Show only PK/FK columns"
          >
            <KeyRound className="h-3 w-3" />
            <span>{keysOnly ? "Keys Only" : "All Cols"}</span>
          </button>

          {/* Zoom Controls */}
          <button
            onClick={() => applyZoomAtPoint(zoom - 0.1)}
            className="rounded border border-slate-700 bg-slate-800/80 p-1.5 text-slate-200 hover:bg-slate-700"
            title="Zoom out (Ctrl + -)"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => applyZoomAtPoint(1)}
            className="min-w-[46px] rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-center font-mono text-[11px] text-slate-300 hover:text-white"
            title="Reset zoom 100% (Ctrl + 0)"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            onClick={() => applyZoomAtPoint(zoom + 0.1)}
            className="rounded border border-slate-700 bg-slate-800/80 p-1.5 text-slate-200 hover:bg-slate-700"
            title="Zoom in (Ctrl + +)"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>

          <button
            onClick={handleFitToScreen}
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/80 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
            title="Fit all tables to screen"
          >
            <Scan className="h-3 w-3" />
            <span>Fit</span>
          </button>

          <button
            onClick={() => {
              setZoom(1);
              setPositions(computeInitialPositions(tables, keysOnly));
            }}
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/80 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
            title="Reset layout"
          >
            <RotateCcw className="h-3 w-3" />
            <span className="hidden sm:inline">Auto Layout</span>
          </button>

          <button
            onClick={handleCopyMermaid}
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/80 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
          >
            {copiedMermaid ? (
              <Check className="h-3 w-3 text-emerald-400" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            <span className="hidden sm:inline">
              {copiedMermaid ? "Copied" : "Mermaid"}
            </span>
          </button>

          <button
            onClick={() => setIsFullscreen((v) => !v)}
            className="rounded border border-slate-700 bg-slate-800/80 p-1.5 text-slate-200 hover:bg-slate-700"
            title={isFullscreen ? "Exit Fullscreen (Esc)" : "Fullscreen"}
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Hovered relation pill */}
      {hoveredRelation && (
        <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 font-mono text-[11px] text-cyan-200">
          FK: {hoveredRelation.from_table}.{hoveredRelation.from_column} &rarr;{" "}
          {hoveredRelation.to_table}.{hoveredRelation.to_column}
        </div>
      )}

      {/* Interactive Canvas */}
      <div
        ref={viewportRef}
        onPointerDown={handleViewportPointerDown}
        onPointerMove={handleViewportPointerMove}
        onPointerUp={handleViewportPointerUp}
        onPointerCancel={handleViewportPointerUp}
        className={`relative overflow-auto rounded-xl border border-slate-800 bg-[#050811] bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:18px_18px] ${
          isFullscreen ? "flex-1" : "h-[64vh]"
        } ${isPanning || spacePressed ? "cursor-grabbing" : "cursor-grab"}`}
      >
        <div
          className="relative origin-top-left"
          style={{
            width: canvasBounds.width * zoom,
            height: canvasBounds.height * zoom,
          }}
        >
          <div
            className="relative origin-top-left"
            style={{
              width: canvasBounds.width,
              height: canvasBounds.height,
              transform: `scale(${zoom})`,
            }}
          >
            {/* Relation SVG Layer */}
            <svg
              width={canvasBounds.width}
              height={canvasBounds.height}
              className="absolute inset-0"
            >
              <defs>
                <marker
                  id="erd-arrow"
                  markerWidth="8"
                  markerHeight="8"
                  refX="7"
                  refY="4"
                  orient="auto"
                >
                  <path d="M0,1 L7,4 L0,7 Z" fill="#38bdf8" />
                </marker>
                <marker
                  id="erd-arrow-dim"
                  markerWidth="8"
                  markerHeight="8"
                  refX="7"
                  refY="4"
                  orient="auto"
                >
                  <path d="M0,1 L7,4 L0,7 Z" fill="#475569" />
                </marker>
              </defs>

              {relations.map((rel) => {
                const fromPos = positions[rel.from_table];
                const toPos = positions[rel.to_table];
                const fromTable = tables.find((t) => t.name === rel.from_table);
                const toTable = tables.find((t) => t.name === rel.to_table);
                if (!fromPos || !toPos || !fromTable || !toTable) return null;

                const fromVisCols = getVisibleColumns(fromTable, keysOnly);
                const toVisCols = getVisibleColumns(toTable, keysOnly);
                const fromColIdx = Math.max(
                  0,
                  fromVisCols.findIndex((c) => c.column_name === rel.from_column)
                );
                const toColIdx = Math.max(
                  0,
                  toVisCols.findIndex((c) => c.column_name === rel.to_column)
                );

                const y1 = fromPos.y + HEADER_HEIGHT + fromColIdx * ROW_HEIGHT + ROW_HEIGHT / 2;
                const y2 = toPos.y + HEADER_HEIGHT + toColIdx * ROW_HEIGHT + ROW_HEIGHT / 2;

                const fromLeft = fromPos.x > toPos.x + CARD_WIDTH;
                const x1 = fromLeft ? fromPos.x : fromPos.x + CARD_WIDTH;
                const x2 = fromLeft ? toPos.x + CARD_WIDTH : toPos.x;

                const offset = Math.max(40, Math.abs(x2 - x1) * 0.45);
                const cx1 = fromLeft ? x1 - offset : x1 + offset;
                const cx2 = fromLeft ? x2 + offset : x2 - offset;
                const d = `M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`;

                const hasActiveFocus = hoveredTable !== null || hoveredRelation !== null;
                const isHighlighted =
                  !hasActiveFocus ||
                  rel.from_table === hoveredTable ||
                  rel.to_table === hoveredTable ||
                  hoveredRelation?.constraint_name === rel.constraint_name;

                return (
                  <g
                    key={`${rel.constraint_name}-${rel.from_column}`}
                    onMouseEnter={() => setHoveredRelation(rel)}
                    onMouseLeave={() => setHoveredRelation(null)}
                    className="cursor-pointer"
                  >
                    <path d={d} fill="none" stroke="transparent" strokeWidth={12} />
                    <path
                      d={d}
                      fill="none"
                      stroke={isHighlighted ? "#38bdf8" : "#334155"}
                      strokeWidth={isHighlighted ? 2 : 1.25}
                      strokeOpacity={isHighlighted ? 0.92 : 0.4}
                      markerEnd={isHighlighted ? "url(#erd-arrow)" : "url(#erd-arrow-dim)"}
                    />
                  </g>
                );
              })}
            </svg>

            {/* Table Node Cards */}
            {tables.map((t) => {
              const pos = positions[t.name] || { x: 20, y: 20 };
              const visCols = getVisibleColumns(t, keysOnly);
              const hasActiveFocus = hoveredTable !== null || hoveredRelation !== null;
              const isSearchMatch =
                tableSearch.trim().length > 0 &&
                t.name.toLowerCase().includes(tableSearch.trim().toLowerCase());
              const dimmed =
                (hasActiveFocus && !relatedTables.has(t.name)) ||
                (tableSearch.trim().length > 0 && !isSearchMatch);

              return (
                <div
                  key={t.name}
                  data-erd-card="true"
                  onPointerDown={(e) => handleCardPointerDown(e, t.name)}
                  onMouseEnter={() => setHoveredTable(t.name)}
                  onMouseLeave={() => setHoveredTable(null)}
                  style={{
                    width: CARD_WIDTH,
                    transform: `translate(${pos.x}px, ${pos.y}px)`,
                  }}
                  className={`absolute top-0 left-0 select-none rounded-xl border bg-[#0d1322]/95 shadow-lg transition-opacity ${
                    spacePressed ? "cursor-grab" : "cursor-move"
                  } ${
                    hoveredTable === t.name || isSearchMatch
                      ? "z-20 border-cyan-400/70 ring-1 ring-cyan-400/30"
                      : "z-10 border-slate-700/90"
                  } ${dimmed ? "opacity-35" : "opacity-100"}`}
                >
                  <div
                    className="flex items-center justify-between rounded-t-xl border-b border-slate-800 bg-[#11192d] px-3"
                    style={{ height: HEADER_HEIGHT }}
                  >
                    <span className="truncate font-mono text-xs font-semibold text-white">
                      {t.name}
                    </span>
                    {onOpenTable && (
                      <button
                        onClick={() => onOpenTable(t.name)}
                        title={`Open ${t.name} data`}
                        className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-cyan-300"
                      >
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  <div className="py-1">
                    {visCols.map((c) => (
                      <div
                        key={c.column_name}
                        style={{ height: ROW_HEIGHT }}
                        className="flex items-center justify-between gap-2 px-3 font-mono text-[11px]"
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          {c.is_pk && (
                            <span className="shrink-0 rounded bg-amber-500/20 px-1 text-[9px] font-bold text-amber-300">
                              PK
                            </span>
                          )}
                          {!c.is_pk && c.is_fk && (
                            <span className="shrink-0 rounded bg-cyan-500/20 px-1 text-[9px] font-bold text-cyan-300">
                              FK
                            </span>
                          )}
                          <span className="truncate text-slate-200">{c.column_name}</span>
                        </span>
                        <span className="shrink-0 text-[10px] text-slate-500">
                          {c.data_type
                            .replace("timestamp with time zone", "timestamptz")
                            .replace("character varying", "varchar")}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
