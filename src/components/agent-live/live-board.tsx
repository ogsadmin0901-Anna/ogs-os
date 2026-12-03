"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bot, CheckCircle2, LifeBuoy, RotateCcw, ShieldCheck, type LucideIcon } from "lucide-react";
import { getLiveBoard } from "@/actions/agent-live";
import { actionErrorMessage } from "@/lib/action-error";
import { clockLabel } from "@/lib/agent/live-model";
import type { LiveBoardData, LiveLane, TodayStats } from "@/lib/agent/live-types";
import { cn } from "@/lib/utils";
import { LiveLanes } from "./live-lanes";
import { LivePipeline } from "./live-pipeline";
import { LiveAgentPanel } from "./live-agent-panel";
import { FOCUS } from "./live-ui";

// Màn Agent Control (docs/superpowers/specs/2026-11-17-agent-live-board-design.md) — tông sáng như mọi trang của app: tiêu đề + giờ
// cập nhật → 5 ô số hôm nay → làn agent chảy vào trung tâm "Ogs OS" → luồng việc kiểu board. Tự tải lại mỗi 5 giây khi tab đang mở (tab ẩn thì dừng, mở lại thì
// tải ngay). Lỗi tải giữ số cũ + báo dòng đỏ.

const POLL_MS = 5_000;
const FLASH_MS = 1_600;

export function LiveBoard({ initial }: { initial: LiveBoardData }) {
  const [data, setData] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [openLaneId, setOpenLaneId] = useState<string | null>(null);
  const [flashHuman, setFlashHuman] = useState(false);
  const loading = useRef(false);
  const humanCol = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    try {
      setData(await getLiveBoard());
      setError(null);
    } catch (err) {
      setError(actionErrorMessage(err, "Không tải được dữ liệu mới"));
    } finally {
      loading.current = false;
    }
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (timer) return;
      timer = setInterval(() => void refresh(), POLL_MS);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void refresh();
        start();
      } else stop();
    };
    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refresh]);

  useEffect(() => {
    if (!flashHuman) return;
    const t = setTimeout(() => setFlashHuman(false), FLASH_MS);
    return () => clearTimeout(t);
  }, [flashHuman]);

  const showNeedsHuman = useCallback(() => {
    const col = humanCol.current;
    if (!col) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    col.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center", inline: "start" });
    col.focus({ preventScroll: true });
    setFlashHuman(true);
  }, []);

  const now = new Date(data.now);
  const openLane = data.lanes.find((l) => l.id === openLaneId) ?? null;
  const closePanel = useCallback(() => setOpenLaneId(null), []);
  const openPanel = useCallback((lane: LiveLane) => setOpenLaneId(lane.id), []);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Agent Control</h1>
          <p className="mt-0.5 text-[14px] text-slate-500">Mỗi làn là một agent AI: đang làm việc nào, ở bước nào, hay đang đứng chờ vì sao.</p>
        </div>
        <p className={cn("inline-flex items-center gap-2 text-[13px]", error ? "text-red-700" : "text-slate-500")} aria-live="polite">
          <span aria-hidden className="relative flex size-2">
            {!error && <span className="absolute inline-flex size-full rounded-full bg-emerald-400 opacity-60 motion-safe:animate-ping" />}
            <span className={cn("relative inline-flex size-2 rounded-full", error ? "bg-red-500" : "bg-emerald-500")} />
          </span>
          {error ? "Mất kết nối với OS, đang thử lại" : `Cập nhật lúc ${clockLabel(now, now)}`}
        </p>
      </header>

      {error && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">
          {error}. Số trên màn là lần tải gần nhất.
        </p>
      )}

      <TodayTiles today={data.today} onNeedsHuman={showNeedsHuman} />
      <LiveLanes lanes={data.lanes} queues={data.queues} now={now} working={data.today.working} onOpen={openPanel} />
      <LivePipeline columns={data.columns} now={now} flashHuman={flashHuman} humanRef={humanCol} />
      <LiveAgentPanel lane={openLane} queue={openLane ? data.queues[openLane.botId] : undefined} now={now} onClose={closePanel} />
    </div>
  );
}

interface Tile {
  key: string;
  icon: LucideIcon;
  label: string;
  value: React.ReactNode;
  alert?: boolean;
  onClick?: () => void;
}

function TodayTiles({ today, onNeedsHuman }: { today: TodayStats; onNeedsHuman: () => void }) {
  const needs = today.needsHuman > 0;
  const tiles: Tile[] = [
    { key: "done", icon: CheckCircle2, label: "Việc xong hôm nay", value: today.done },
    { key: "returns", icon: RotateCcw, label: "Lần bị trả về để sửa", value: today.returns },
    { key: "human", icon: LifeBuoy, label: "Việc cần người giúp", value: today.needsHuman, alert: needs, onClick: needs ? onNeedsHuman : undefined },
    { key: "approve", icon: ShieldCheck, label: "Chờ người duyệt code", value: today.waitingApproval },
    {
      key: "working",
      icon: Bot,
      label: "Agent đang làm việc",
      value: (
        <>
          {today.working}
          <span className="text-[14px] font-medium text-slate-400">/{today.total}</span>
        </>
      ),
    },
  ];
  return (
    <ul aria-label="Hôm nay" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5 lg:gap-3">
      {tiles.map((t) => (
        <li key={t.key} className={cn(t.key === "working" && "col-span-2 sm:col-span-1")}>
          <TileBody tile={t} />
        </li>
      ))}
    </ul>
  );
}

function TileBody({ tile }: { tile: Tile }) {
  const cls = cn(
    "flex h-full w-full items-start gap-3 rounded-xl border px-3 py-3 text-left sm:px-4",
    tile.alert ? "border-red-200 bg-red-50" : "border-slate-200 bg-white",
  );
  const inner = (
    <>
      <tile.icon aria-hidden className={cn("mt-0.5 hidden size-4 shrink-0 sm:block", tile.alert ? "text-red-500" : "text-slate-400")} strokeWidth={2.2} />
      <span className="min-w-0">
        <span className={cn("block text-[12px] font-medium", tile.alert ? "text-red-700" : "text-slate-500")}>{tile.label}</span>
        <span className={cn("block text-[22px] font-semibold leading-tight tabular-nums", tile.alert ? "text-red-700" : "text-slate-900")}>{tile.value}</span>
        {tile.onClick && <span className="mt-0.5 block text-[12px] font-medium text-red-600 underline decoration-red-300 underline-offset-2">Xem các việc</span>}
      </span>
    </>
  );
  if (!tile.onClick) return <div className={cls}>{inner}</div>;
  return (
    <button type="button" onClick={tile.onClick} className={cn(cls, "transition-colors hover:bg-red-100/70", FOCUS)}>
      {inner}
    </button>
  );
}
