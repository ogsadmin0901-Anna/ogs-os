"use client";

import { useSyncExternalStore } from "react";
import { getOnlineUsers } from "@/actions/chat";
import { cn } from "@/lib/utils";

// Chấm Online ở góc avatar (OGS-147): xanh = có hoạt động trong 5 phút (actions/chat.ts getOnlineUsers), xám = không. Dùng ở Chat,
// Người phối hợp, danh sách thành viên (tab Thành viên của space, hộp Thành viên kênh chat) — ai cũng thấy, như Chat. KHÔNG gắn vào
// UserAvatar dùng chung (đụng mọi màn). Đặt làm con của <UserAvatar> (avatar đã `relative`).

const DOT_SIZE = {
  sm: "h-2 w-2 border",
  md: "h-2.5 w-2.5 border-2",
} as const;

export function OnlineDot({ online, size = "md" }: { online: boolean; size?: keyof typeof DOT_SIZE }) {
  return (
    <span
      aria-hidden
      className={cn("absolute -bottom-0.5 -right-0.5 rounded-full border-white", DOT_SIZE[size], online ? "bg-green-500" : "bg-slate-300")}
    />
  );
}

// ---------- Danh sách người đang Online, dùng chung cho mọi chấm trên trang (1 lần gọi / phút) ----------

const POLL_MS = 60_000;

let onlineIds: ReadonlySet<string> | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let loading = false;
const listeners = new Set<() => void>();

async function load() {
  if (loading || document.visibilityState !== "visible") return;
  loading = true;
  try {
    const rows = await getOnlineUsers();
    onlineIds = new Set(rows.filter((r) => r.online).map((r) => r.id));
    for (const listener of [...listeners]) listener();
  } catch {
    // Mất mạng / hết phiên: giữ trạng thái cũ, lần sau thử lại.
  } finally {
    loading = false;
  }
}

const onVisible = () => {
  if (document.visibilityState === "visible") void load();
};

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    void load();
    timer = setInterval(() => void load(), POLL_MS);
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    if (timer) clearInterval(timer);
    timer = null;
    window.removeEventListener("focus", onVisible);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

/** Id người đang Online; null = chưa tải xong (chưa hiện chấm). */
export function useOnlineUserIds(): ReadonlySet<string> | null {
  return useSyncExternalStore(subscribe, () => onlineIds, () => null);
}

/** Chấm Online của 1 người — tự lấy trạng thái; chưa tải xong thì không hiện. */
export function PresenceDot({ userId, size }: { userId: string; size?: keyof typeof DOT_SIZE }) {
  const ids = useOnlineUserIds();
  if (!ids) return null;
  return <OnlineDot online={ids.has(userId)} size={size} />;
}
