"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { listDiscussions } from "@/actions/discussions";
import type { DiscussionSessionSummary } from "@/lib/discussion/types";
import { DISCUSSION_PARAM } from "@/lib/discussion/ui-helpers";
import { DiscussionSessionList } from "./discussion-session-list";
import { DiscussionDialog } from "./discussion-dialog";

interface DiscussionProposalsProps {
  spaceId: string;
  /** Trang dự án: chỉ phiên của dự án này. */
  projectId?: string | null;
  className?: string;
}

/** Ghi / xoá `?discussion=` (giữ các tham số khác) mà không gọi lại server — link chia sẻ mở sẵn hộp duyệt. */
function writeDiscussionToUrl(id: string | null) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set(DISCUSSION_PARAM, id);
  else url.searchParams.delete(DISCUSSION_PARAM);
  window.history.replaceState(null, "", url);
}

/**
 * Khung "Đề xuất từ trao đổi với Claude" phía trên danh sách Discovery + hộp duyệt 1 phiên.
 * Dùng ở: trang Discovery của space, bảng Feedback (Discovery của space có bảng Feedback), tab Discovery của trang dự án.
 * Spec: docs/superpowers/specs/2026-11-23-voice-discussion-discovery-design.md ("Giao diện OS", quyết định 4 — `?discussion=<id>`).
 */
export function DiscussionProposals({ spaceId, projectId = null, className }: DiscussionProposalsProps) {
  const searchParams = useSearchParams();
  const urlId = searchParams?.get(DISCUSSION_PARAM) ?? null;
  const [openId, setOpenId] = useState<string | null>(urlId);
  // Link sâu đổi từ bên ngoài (bấm link thông báo khi đang ở trang) → mở phiên đó.
  const [seenUrlId, setSeenUrlId] = useState(urlId);
  if (urlId !== seenUrlId) {
    setSeenUrlId(urlId);
    setOpenId(urlId);
  }

  const [sessions, setSessions] = useState<DiscussionSessionSummary[]>([]);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let cancelled = false;
    listDiscussions({ spaceId, projectId })
      .then((list) => { if (!cancelled) setSessions(list.filter((s) => s.pendingCount > 0)); })
      // Cố ý im lặng: khung chỉ là phần thêm — lỗi (vd phần máy chủ chưa có) thì không hiện khung, trang Discovery vẫn chạy bình thường.
      .catch(() => { if (!cancelled) setSessions([]); });
    return () => { cancelled = true; };
  }, [spaceId, projectId, version]);

  const open = useCallback((id: string) => {
    setOpenId(id);
    writeDiscussionToUrl(id);
  }, []);
  const close = useCallback(() => {
    setOpenId(null);
    writeDiscussionToUrl(null);
  }, []);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  return (
    <>
      {sessions.length > 0 && (
        <DiscussionSessionList sessions={sessions} hideProject={projectId !== null} onOpen={open} className={className} />
      )}
      {openId && <DiscussionDialog key={openId} sessionId={openId} onChanged={reload} onClose={close} />}
    </>
  );
}
