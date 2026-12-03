"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateTestCase } from "@/actions/test-cases";
import { RESULT_DOT } from "@/lib/constants";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { actionErrorMessage } from "@/lib/action-error";

interface TestRound {
  id: string;
  roundNumber: number;
  result: string;
}

interface TestCase {
  id: string;
  title: string;
  status: string;
  updatedAt: Date;
  fileUrl: string | null;
  product: { id: string; name: string } | null;
  createdBy: { id: string; name: string };
  assignee: { id: string; name: string; avatarUrl?: string | null } | null;
  rounds: TestRound[];
  _count: { rounds: number };
}

const COLUMNS = [
  { status: "PENDING", label: "Pending", accent: "#f59e0b", accentLight: "#fffbeb", icon: "clock" },
  { status: "ROLLBACK", label: "Rollback", accent: "#ef4444", accentLight: "#fef2f2", icon: "alert" },
  { status: "DONE", label: "Done", accent: "#22c55e", accentLight: "#f0fdf4", icon: "check" },
] as const;

function StatusIcon({ type, size = 12 }: { type: string; size?: number }) {
  const props = { width: size, height: size, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (type) {
    case "clock": return <svg {...props}><circle cx="8" cy="8" r="5" /><path d="M8 6v2.5l1.5 1" /></svg>;
    case "check": return <svg {...props}><circle cx="8" cy="8" r="5" /><path d="M6 8l1.5 1.5L10 6.5" /></svg>;
    case "alert": return <svg {...props}><circle cx="8" cy="8" r="5" /><path d="M8 6v2M8 10h.01" /></svg>;
    default: return null;
  }
}

export function TestCaseBoard({ testCases: initialTestCases }: { testCases: TestCase[] }) {
  const router = useRouter();
  const [testCases, setTestCases] = useState(initialTestCases);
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

  if (initialTestCases !== testCases && !draggingId && !updating) {
    setTestCases(initialTestCases);
  }

  useEffect(() => {
    if (!draggingId) return;
    draggingIdRef.current = draggingId;

    // Cache column rects once at drag start
    const rects: Record<string, DOMRect> = {};
    for (const [status, el] of Object.entries(colRefs.current)) {
      if (el) rects[status] = el.getBoundingClientRect();
    }
    cachedRects.current = rects;

    function tick() {
      const { x, y } = lastPointer.current;

      if (overlayRef.current) {
        overlayRef.current.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      }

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

  const handlePointerDown = useCallback((e: React.PointerEvent, tc: TestCase) => {
    if (e.button !== 0) return;
    e.preventDefault();

    setDraggingId(tc.id);
    dragSourceCol.current = tc.status;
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

    const tc = testCases.find((t) => t.id === currentDragId);
    if (!tc || tc.status === targetStatus) {
      setDraggingId(null);
      setDragOverCol(null);
      dragSourceCol.current = null;
      return;
    }

    // DONE/ROLLBACK require an uploaded Excel test file — guide the user instead of
    // an optimistic move that snaps back.
    if ((targetStatus === "DONE" || targetStatus === "ROLLBACK") && !tc.fileUrl) {
      toast.error("Cần upload file Excel test trước khi chuyển trạng thái này.");
      setDraggingId(null);
      setDragOverCol(null);
      dragSourceCol.current = null;
      return;
    }

    const prevItems = testCases;
    setTestCases((prev) => prev.map((t) => t.id === currentDragId ? { ...t, status: targetStatus } : t));
    setDropping(targetStatus);
    setDraggingId(null);
    setDragOverCol(null);
    setIsDragMoving(false);
    dragSourceCol.current = null;
    setUpdating(true);

    try {
      await updateTestCase(currentDragId, { status: targetStatus });
      const col = COLUMNS.find((c) => c.status === targetStatus);
      toast.success(`Moved to ${col?.label ?? targetStatus}`);
      router.refresh();
    } catch (err) {
      setTestCases(prevItems);
      toast.error(actionErrorMessage(err, "Failed to update status"));
    } finally {
      setTimeout(() => setDropping(null), 400);
      setUpdating(false);
    }
  }, [testCases, router]);
  handleDropRef.current = handleDrop;

  const draggingTC = testCases.find((t) => t.id === draggingId);
  const draggingCol = COLUMNS.find((c) => c.status === dragSourceCol.current);

  return (
    <>
      <div
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
        style={{ userSelect: draggingId ? "none" : undefined }}
      >
        {COLUMNS.map((col) => {
          const colItems = testCases.filter((tc) => tc.status === col.status);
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
                  ? `inset 0 0 0 2px ${col.accent}50, 0 0 24px -4px ${col.accent}20`
                  : justDropped
                    ? `inset 0 0 0 2px ${col.accent}30`
                    : "none",
                transform: isOver && isValidTarget ? "scale(1.01)" : "scale(1)",
              }}
            >
              <div className="flex items-center gap-2 px-3 py-2.5">
                <span
                  className="flex h-5 w-5 items-center justify-center rounded-md"
                  style={{ background: `${col.accent}18`, color: col.accent }}
                >
                  <StatusIcon type={col.icon} size={11} />
                </span>
                <span className="text-[12px] font-semibold text-slate-700">{col.label}</span>
                <span
                  className="ml-auto flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold"
                  style={{
                    background: colItems.length > 0 ? `${col.accent}14` : "#f1f5f9",
                    color: colItems.length > 0 ? col.accent : "#94a3b8",
                  }}
                >
                  {colItems.length}
                </span>
              </div>

              <div
                className="flex-1 space-y-1.5 px-2 pb-2"
                style={{ minHeight: isDragging ? "120px" : "80px" }}
              >
                {colItems.map((tc) => {
                  const isDraggedCard = draggingId === tc.id;
                  const lastResult = tc.rounds[0]?.result;
                  return (
                    <div
                      key={tc.id}
                      onPointerDown={(e) => handlePointerDown(e, tc)}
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
                          borderColor: isDraggedCard ? `${col.accent}40` : "rgba(226,232,240,0.6)",
                          boxShadow: isDraggedCard
                            ? `0 0 0 2px ${col.accent}20`
                            : "0 1px 2px 0 rgba(0,0,0,0.03)",
                        }}
                      >
                        <div className="absolute left-0 top-0 h-full w-[3px] rounded-l-lg" style={{ background: col.accent, opacity: 0.5 }} />

                        <div className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded opacity-0 transition-opacity group-hover:opacity-60">
                          <svg width="10" height="10" viewBox="0 0 10 10" fill="#94a3b8">
                            <circle cx="3" cy="2" r="1" /><circle cx="7" cy="2" r="1" />
                            <circle cx="3" cy="5" r="1" /><circle cx="7" cy="5" r="1" />
                            <circle cx="3" cy="8" r="1" /><circle cx="7" cy="8" r="1" />
                          </svg>
                        </div>

                        <div
                          className="px-3 py-2.5 pl-4"
                          onClick={() => { if (!didDrag.current && !draggingId) router.push(`/test-cases/${tc.id}`); }}
                          role="link"
                          tabIndex={0}
                        >
                          <div className="mb-1.5 flex items-center gap-1.5">
                            {lastResult && (
                              <>
                                <span className={`h-[6px] w-[6px] rounded-full ${RESULT_DOT[lastResult] ?? "bg-slate-400"}`} />
                                <span className="text-[10px] font-semibold text-slate-400">{lastResult.replace("_", " ")}</span>
                              </>
                            )}
                            <span className="ml-auto flex items-center gap-1.5">
                              {tc.fileUrl ? (
                                <span className="inline-flex items-center gap-0.5 rounded bg-green-100 px-1 py-[1px] text-[8px] font-bold text-green-700">
                                  <svg width="8" height="8" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3.5 8.5L6.5 11.5L12.5 4.5" /></svg>
                                  File
                                </span>
                              ) : (
                                <span className="inline-flex items-center rounded bg-red-50 px-1 py-[1px] text-[8px] font-bold text-red-400">No file</span>
                              )}
                              <span className="text-[10px] text-slate-400">R{tc._count.rounds}</span>
                            </span>
                          </div>
                          <p className="mb-2 line-clamp-2 text-[12px] font-medium leading-[1.4] text-slate-800">{tc.title}</p>
                          <div className="flex items-center justify-between">
                            <span className="max-w-[80px] truncate text-[10px] text-slate-400">{tc.product?.name ?? ""}</span>
                            {tc.assignee && (
                              <UserCardTrigger userId={tc.assignee.id} name={tc.assignee.name}>
                                <UserAvatar
                                  name={tc.assignee.name}
                                  avatarUrl={tc.assignee.avatarUrl}
                                  className="flex h-[18px] w-[18px] items-center justify-center rounded-full text-[7px] font-bold text-white"
                                  title={tc.assignee.name}
                                  style={{ background: col.accent, opacity: tc.assignee.avatarUrl ? undefined : 0.7 }}
                                />
                              </UserCardTrigger>
                            )}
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
                      borderColor: isOver ? col.accent : `${col.accent}30`,
                      background: isOver ? `${col.accent}08` : "transparent",
                      minHeight: isOver ? "56px" : "44px",
                    }}
                  >
                    <div className="flex items-center gap-1.5" style={{ color: isOver ? col.accent : `${col.accent}80` }}>
                      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                        <path d="M8 3v10M3 8h10" />
                      </svg>
                      <span className="text-[11px] font-semibold">
                        {isOver ? `Drop to ${col.label}` : `Move to ${col.label}`}
                      </span>
                    </div>
                  </div>
                )}

                {colItems.length === 0 && !isDragging && (
                  <div className="flex h-[80px] items-center justify-center rounded-lg border border-dashed border-slate-200/60">
                    <span className="text-[11px] text-slate-300">No test cases</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {draggingId && draggingTC && draggingCol && isDragMoving && createPortal(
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
              boxShadow: `0 20px 40px -8px rgba(0,0,0,0.18), 0 0 0 1px ${draggingCol.accent}30`,
            }}
          >
            <div className="absolute left-0 top-0 h-full w-[3px] rounded-l-lg" style={{ background: draggingCol.accent }} />
            <div className="px-3 py-2.5 pl-4">
              <div className="mb-1.5 flex items-center gap-1.5">
                {draggingTC.rounds[0]?.result && (
                  <>
                    <span className={`h-[6px] w-[6px] rounded-full ${RESULT_DOT[draggingTC.rounds[0].result] ?? "bg-slate-400"}`} />
                    <span className="text-[10px] font-semibold text-slate-400">{draggingTC.rounds[0].result.replace("_", " ")}</span>
                  </>
                )}
                <span className="ml-auto flex items-center gap-1.5">
                  {draggingTC.fileUrl ? (
                    <span className="inline-flex items-center gap-0.5 rounded bg-green-100 px-1 py-[1px] text-[8px] font-bold text-green-700">
                      <svg width="8" height="8" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3.5 8.5L6.5 11.5L12.5 4.5" /></svg>
                      File
                    </span>
                  ) : (
                    <span className="inline-flex items-center rounded bg-red-50 px-1 py-[1px] text-[8px] font-bold text-red-400">No file</span>
                  )}
                  <span className="text-[10px] text-slate-400">R{draggingTC._count.rounds}</span>
                </span>
              </div>
              <p className="mb-2 line-clamp-2 text-[12px] font-medium leading-[1.4] text-slate-800">{draggingTC.title}</p>
              <div className="flex items-center justify-between">
                <span className="max-w-[80px] truncate text-[10px] text-slate-400">{draggingTC.product?.name ?? ""}</span>
                {draggingTC.assignee && (
                  <UserAvatar name={draggingTC.assignee.name} avatarUrl={draggingTC.assignee.avatarUrl} className="flex h-[18px] w-[18px] items-center justify-center rounded-full text-[7px] font-bold text-white" style={{ background: draggingCol.accent }} />
                )}
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
