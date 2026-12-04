"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateBug } from "@/actions/bugs";
import { getMissingResolveFields } from "@/lib/bug-rules";
import { SEVERITY_DOT, ENV_BADGE } from "@/lib/constants";
import { formatRelativeTime } from "@/lib/format-date";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { actionErrorMessage } from "@/lib/action-error";

interface Bug {
  id: string;
  title: string;
  environment: string;
  severity: string;
  status: string;
  createdAt: Date;
  rootCause: string | null;
  solution: string | null;
  expectedSolveDate: Date | null;
  product: { id: string; name: string } | null;
  reporter: { id?: string; name: string };
  assignee: { id?: string; name: string; avatarUrl?: string | null } | null;
  _count: { comments: number };
}

const COLUMNS = [
  { status: "NEW", label: "New", accent: "var(--brand-500)", accentLight: "var(--brand-50)", icon: "circle" },
  { status: "IN_PROGRESS", label: "In Progress", accent: "#f59e0b", accentLight: "#fffbeb", icon: "clock" },
  { status: "RESOLVED", label: "Resolved", accent: "#22c55e", accentLight: "#f0fdf4", icon: "check" },
] as const;

/** Màu cột pha trong suốt — accent có thể là hex hoặc var(--brand-*) (cột theo màu chủ đạo, OGS-9) nên không ghép mã alpha hex được. */
function tint(color: string, percent: number): string {
  return `color-mix(in srgb, ${color} ${percent}%, transparent)`;
}

function StatusIcon({ type, size = 12 }: { type: string; size?: number }) {
  const props = { width: size, height: size, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (type) {
    case "circle": return <svg {...props}><circle cx="8" cy="8" r="5" /></svg>;
    case "clock": return <svg {...props}><circle cx="8" cy="8" r="5" /><path d="M8 6v2.5l1.5 1" /></svg>;
    case "check": return <svg {...props}><circle cx="8" cy="8" r="5" /><path d="M6 8l1.5 1.5L10 6.5" /></svg>;
    default: return null;
  }
}

export function BugBoard({ bugs: initialBugs }: { bugs: Bug[] }) {
  const router = useRouter();
  const [bugs, setBugs] = useState(initialBugs);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);
  const [dropping, setDropping] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);
  const [isDragMoving, setIsDragMoving] = useState(false);
  const dragSourceCol = useRef<string | null>(null);
  const colRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const didDrag = useRef(false);
  const dragOverColRef = useRef<string | null>(null);
  const draggingIdRef = useRef<string | null>(null);
  const cachedRects = useRef<Record<string, DOMRect>>({});
  const rafId = useRef(0);
  const lastPointer = useRef({ x: 0, y: 0 });
  const handleDropRef = useRef<(status: string) => void>(() => {});

  // Sync with server data
  if (initialBugs !== bugs && !draggingId && !updating) {
    setBugs(initialBugs);
  }

  useEffect(() => {
    if (!draggingId) return;
    draggingIdRef.current = draggingId;

    // Cache column rects once at drag start — avoids layout thrash every frame
    const rects: Record<string, DOMRect> = {};
    for (const [status, el] of Object.entries(colRefs.current)) {
      if (el) rects[status] = el.getBoundingClientRect();
    }
    cachedRects.current = rects;

    function tick() {
      const { x, y } = lastPointer.current;

      // Move overlay via DOM
      if (overlayRef.current) {
        overlayRef.current.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      }

      // Hit test against cached rects
      let found: string | null = null;
      for (const [status, rect] of Object.entries(cachedRects.current)) {
        if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
          found = status;
          break;
        }
      }
      if (found !== dragOverColRef.current) {
        dragOverColRef.current = found;
        setDragOverCol(found);
      }

      rafId.current = requestAnimationFrame(tick);
    }

    function onPointerMove(e: PointerEvent) {
      if (!didDrag.current) {
        didDrag.current = true;
        setIsDragMoving(true);
        rafId.current = requestAnimationFrame(tick);
      }
      // Just store coords — rAF loop reads them
      lastPointer.current.x = e.clientX;
      lastPointer.current.y = e.clientY;
    }

    function onPointerUp() {
      cancelAnimationFrame(rafId.current);
      const col = dragOverColRef.current;
      if (col && draggingIdRef.current && didDrag.current) {
        handleDropRef.current(col);
      } else {
        setDraggingId(null);
        setDragOverCol(null);
        dragSourceCol.current = null;
      }
      didDrag.current = false;
      draggingIdRef.current = null;
      dragOverColRef.current = null;
      setIsDragMoving(false);
    }

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      cancelAnimationFrame(rafId.current);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draggingId]);

  const handlePointerDown = useCallback((e: React.PointerEvent, bug: Bug) => {
    if (e.button !== 0) return;
    e.preventDefault();

    setDraggingId(bug.id);
    dragSourceCol.current = bug.status;
    didDrag.current = false;
    lastPointer.current = { x: e.clientX, y: e.clientY };

    requestAnimationFrame(() => {
      if (overlayRef.current) {
        overlayRef.current.style.transform = `translate(${e.clientX}px, ${e.clientY}px) translate(-50%, -50%)`;
      }
    });
  }, []);

  const handleDrop = useCallback(async (targetStatus: string) => {
    const currentDragId = draggingIdRef.current;
    if (!currentDragId) return;

    const bug = bugs.find((b) => b.id === currentDragId);
    if (!bug || bug.status === targetStatus) {
      setDraggingId(null);
      setDragOverCol(null);
      dragSourceCol.current = null;
      return;
    }

    // Resolving needs Root Cause, Solution, and Expected Solve Date (centralized
    // gate, mirrors updateBug server-side) — none of which can be entered on the
    // board. Guide the user to the detail instead of an optimistic move that snaps
    // back when the server rejects it.
    if (targetStatus === "RESOLVED") {
      const missing = getMissingResolveFields(bug);
      if (missing.length > 0) {
        toast.error(`Cần điền ${missing.join(", ")} — mở bug để Resolve.`);
        setDraggingId(null);
        setDragOverCol(null);
        dragSourceCol.current = null;
        return;
      }
    }

    const prevBugs = bugs;
    setBugs((prev) => prev.map((b) => b.id === currentDragId ? { ...b, status: targetStatus } : b));
    setDropping(targetStatus);
    setDraggingId(null);
    setDragOverCol(null);
    setIsDragMoving(false);
    dragSourceCol.current = null;
    setUpdating(true);

    try {
      await updateBug(currentDragId, { status: targetStatus });
      const col = COLUMNS.find((c) => c.status === targetStatus);
      toast.success(`Moved to ${col?.label ?? targetStatus}`);
      router.refresh();
    } catch (err) {
      setBugs(prevBugs);
      toast.error(actionErrorMessage(err, "Failed to update status"));
    } finally {
      setTimeout(() => setDropping(null), 400);
      setUpdating(false);
    }
  }, [bugs, router]);
  handleDropRef.current = handleDrop;

  const draggingBug = bugs.find((b) => b.id === draggingId);
  const draggingCol = COLUMNS.find((c) => c.status === dragSourceCol.current);

  return (
    <>
      <div
        className="grid grid-cols-3 gap-3"
        style={{ userSelect: draggingId ? "none" : undefined }}
      >
        {COLUMNS.map((col) => {
          const colBugs = bugs.filter((b) => b.status === col.status);
          const isOver = dragOverCol === col.status;
          const isDragging = !!draggingId;
          const isValidTarget = isDragging && col.status !== dragSourceCol.current;
          const justDropped = dropping === col.status;

          return (
            <div
              key={col.status}
              ref={(el) => { colRefs.current[col.status] = el; }}
              className="flex flex-col rounded-xl transition-all duration-200"
              style={{
                background: isOver && isValidTarget
                  ? col.accentLight
                  : isDragging && isValidTarget
                    ? `color-mix(in srgb, ${col.accentLight} 50%, white)`
                    : "#f8fafc",
                boxShadow: isOver && isValidTarget
                  ? `inset 0 0 0 2px ${tint(col.accent, 31)}, 0 0 24px -4px ${tint(col.accent, 13)}`
                  : justDropped
                    ? `inset 0 0 0 2px ${tint(col.accent, 19)}`
                    : "none",
                transform: isOver && isValidTarget ? "scale(1.01)" : "scale(1)",
              }}
            >
              {/* Column header */}
              <div className="flex items-center gap-2 px-3 py-2.5">
                <span
                  className="flex h-5 w-5 items-center justify-center rounded-md"
                  style={{ background: tint(col.accent, 9), color: col.accent }}
                >
                  <StatusIcon type={col.icon} size={11} />
                </span>
                <span className="text-[12px] font-semibold text-slate-700">{col.label}</span>
                <span
                  className="ml-auto flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold"
                  style={{
                    background: colBugs.length > 0 ? tint(col.accent, 8) : "#f1f5f9",
                    color: colBugs.length > 0 ? col.accent : "#94a3b8",
                  }}
                >
                  {colBugs.length}
                </span>
              </div>

              {/* Cards */}
              <div
                className="flex-1 space-y-1.5 px-2 pb-2"
                style={{ minHeight: isDragging ? "120px" : "80px" }}
              >
                {colBugs.map((bug) => {
                  const isDraggedCard = draggingId === bug.id;
                  return (
                    <div
                      key={bug.id}
                      onPointerDown={(e) => handlePointerDown(e, bug)}
                      className="group relative touch-none"
                      style={{
                        opacity: isDraggedCard ? 0.25 : 1,
                        transform: isDraggedCard ? "scale(0.95)" : "scale(1)",
                        transition: "all 0.2s cubic-bezier(0.2, 0, 0, 1)",
                      }}
                    >
                      <div
                        className="relative cursor-grab overflow-hidden rounded-lg border bg-white transition-all duration-150 active:cursor-grabbing"
                        style={{
                          borderColor: isDraggedCard ? tint(col.accent, 25) : "rgba(226,232,240,0.6)",
                          boxShadow: isDraggedCard
                            ? `0 0 0 2px ${tint(col.accent, 13)}`
                            : "0 1px 2px 0 rgba(0,0,0,0.03)",
                        }}
                      >
                        <div
                          className="absolute left-0 top-0 h-full w-[3px] rounded-l-lg"
                          style={{ background: col.accent, opacity: 0.5 }}
                        />

                        <div className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded opacity-0 transition-opacity group-hover:opacity-60">
                          <svg width="10" height="10" viewBox="0 0 10 10" fill="#94a3b8">
                            <circle cx="3" cy="2" r="1" /><circle cx="7" cy="2" r="1" />
                            <circle cx="3" cy="5" r="1" /><circle cx="7" cy="5" r="1" />
                            <circle cx="3" cy="8" r="1" /><circle cx="7" cy="8" r="1" />
                          </svg>
                        </div>

                        <div
                          className="px-3 py-2.5 pl-4"
                          onClick={() => { if (!didDrag.current && !draggingId) router.push(`/bugs/${bug.id}`); }}
                          role="link"
                          tabIndex={0}
                        >
                          <div className="mb-1.5 flex items-center gap-1.5">
                            <span className={`h-[6px] w-[6px] rounded-full ${SEVERITY_DOT[bug.severity] ?? "bg-slate-400"}`} />
                            <span className="text-[10px] font-semibold text-slate-400">{bug.severity}</span>
                            <span className={`ml-auto rounded-full px-1.5 py-[1px] text-[9px] font-semibold ${ENV_BADGE[bug.environment] ?? "bg-slate-100 text-slate-500"}`}>
                              {bug.environment}
                            </span>
                          </div>
                          <p className="mb-2 line-clamp-2 text-[12px] font-medium leading-[1.4] text-slate-800">{bug.title}</p>
                          <div className="flex items-center justify-between">
                            <span className="max-w-[80px] truncate text-[10px] text-slate-400">{bug.product?.name ?? ""}</span>
                            {bug.assignee && (
                              <UserCardTrigger userId={bug.assignee.id} name={bug.assignee.name}>
                                <UserAvatar
                                  name={bug.assignee.name}
                                  avatarUrl={bug.assignee.avatarUrl}
                                  className="flex h-[18px] w-[18px] items-center justify-center rounded-full text-[7px] font-bold text-white"
                                  title={bug.assignee.name}
                                  style={{ background: col.accent, opacity: bug.assignee.avatarUrl ? undefined : 0.7 }}
                                />
                              </UserCardTrigger>
                            )}
                          </div>
                          <div className="mt-1.5 flex items-center justify-between">
                            <UserCardTrigger userId={bug.reporter.id} name={bug.reporter.name} className="inline-flex min-w-0 max-w-[100px]">
                              <span className="truncate text-[10px] text-slate-400">by <span className="hover:underline">{bug.reporter.name}</span></span>
                            </UserCardTrigger>
                            <span className="text-[10px] text-slate-300">{formatRelativeTime(bug.createdAt)}</span>
                          </div>
                          {/* Solve info indicators */}
                          <div className="mt-1 flex items-center gap-1.5">
                            {bug.rootCause ? <span className="rounded bg-green-50 px-1 py-[1px] text-[8px] font-bold text-green-600">RC ✓</span> : <span className="rounded bg-slate-50 px-1 py-[1px] text-[8px] font-bold text-slate-300">RC</span>}
                            {bug.solution ? <span className="rounded bg-green-50 px-1 py-[1px] text-[8px] font-bold text-green-600">Sol ✓</span> : <span className="rounded bg-slate-50 px-1 py-[1px] text-[8px] font-bold text-slate-300">Sol</span>}
                            {bug.expectedSolveDate ? <span className="rounded bg-blue-50 px-1 py-[1px] text-[8px] font-bold text-blue-600">{new Date(bug.expectedSolveDate).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" })}</span> : <span className="rounded bg-slate-50 px-1 py-[1px] text-[8px] font-bold text-slate-300">No date</span>}
                            {bug._count.comments > 0 && <span className="rounded bg-blue-50 px-1 py-[1px] text-[8px] font-bold text-blue-600">💬 {bug._count.comments}</span>}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {isDragging && isValidTarget && (
                  <div
                    className="flex items-center justify-center rounded-lg border-2 border-dashed transition-all duration-200"
                    style={{
                      borderColor: isOver ? col.accent : tint(col.accent, 19),
                      background: isOver ? tint(col.accent, 3) : "transparent",
                      minHeight: isOver ? "56px" : "44px",
                    }}
                  >
                    <div className="flex items-center gap-1.5" style={{ color: isOver ? col.accent : tint(col.accent, 50) }}>
                      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                        <path d="M8 3v10M3 8h10" />
                      </svg>
                      <span className="text-[11px] font-semibold">
                        {isOver ? `Drop to ${col.label}` : `Move to ${col.label}`}
                      </span>
                    </div>
                  </div>
                )}

                {colBugs.length === 0 && !isDragging && (
                  <div className="flex h-[80px] items-center justify-center rounded-lg border border-dashed border-slate-200/60">
                    <span className="text-[11px] text-slate-300">No bugs</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Floating overlay — position via DOM ref, not state */}
      {draggingId && draggingBug && draggingCol && isDragMoving && createPortal(
        <div
          ref={overlayRef}
          style={{
            position: "fixed",
            left: 0,
            top: 0,
            width: 220,
            zIndex: 9999,
            pointerEvents: "none",
            willChange: "transform",
          }}
        >
          <div
            className="relative overflow-hidden rounded-lg border bg-white"
            style={{
              borderColor: draggingCol.accent,
              boxShadow: `0 20px 40px -8px rgba(0,0,0,0.18), 0 0 0 1px ${tint(draggingCol.accent, 19)}`,
            }}
          >
            <div className="absolute left-0 top-0 h-full w-[3px] rounded-l-lg" style={{ background: draggingCol.accent }} />
            <div className="px-3 py-2.5 pl-4">
              <div className="mb-1.5 flex items-center gap-1.5">
                <span className={`h-[6px] w-[6px] rounded-full ${SEVERITY_DOT[draggingBug.severity] ?? "bg-slate-400"}`} />
                <span className="text-[10px] font-semibold text-slate-400">{draggingBug.severity}</span>
                <span className={`ml-auto rounded-full px-1.5 py-[1px] text-[9px] font-semibold ${ENV_BADGE[draggingBug.environment] ?? "bg-slate-100 text-slate-500"}`}>
                  {draggingBug.environment}
                </span>
              </div>
              <p className="mb-2 line-clamp-2 text-[12px] font-medium leading-[1.4] text-slate-800">{draggingBug.title}</p>
              <div className="flex items-center justify-between">
                <span className="max-w-[80px] truncate text-[10px] text-slate-400">{draggingBug.product?.name ?? ""}</span>
                {draggingBug.assignee && (
                  <UserAvatar name={draggingBug.assignee.name} avatarUrl={draggingBug.assignee.avatarUrl} className="flex h-[18px] w-[18px] items-center justify-center rounded-full text-[7px] font-bold text-white" style={{ background: draggingCol.accent }} />
                )}
              </div>
              <div className="mt-1.5 flex items-center justify-between">
                <span className="max-w-[100px] truncate text-[10px] text-slate-400">by {draggingBug.reporter.name}</span>
                <span className="text-[10px] text-slate-300">{formatRelativeTime(draggingBug.createdAt)}</span>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
