"use client";

import { useEffect, useId } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { formatDiscussionDate } from "@/lib/discussion/ui-helpers";
import type { DiscussionDetail } from "@/lib/discussion/types";
import { useDiscussionDialog } from "./use-discussion-dialog";
import { DiscussionSummary } from "./discussion-summary";
import { DiscussionStoryRow } from "./discussion-story-row";
import { DiscussionDialogFooter } from "./discussion-dialog-footer";
import { useTranslations } from "next-intl";

interface DiscussionDialogProps {
  sessionId: string;
  /** Sau khi duyệt / ẩn — tải lại khung đề xuất. */
  onChanged: () => void;
  onClose: () => void;
}

function DetailMeta({ detail }: { detail: DiscussionDetail }) {
  const parts = [formatDiscussionDate(detail.createdAt), detail.createdBy, detail.project?.name, detail.product?.name]
    .filter((p): p is string => Boolean(p));
  return <p className="mt-0.5 truncate text-[12px] text-slate-500">{parts.join(" · ")}</p>;
}

/** Hộp duyệt 1 phiên trao đổi với Claude (portal ra body). Gắn `key={sessionId}` ở nơi dùng. */
export function DiscussionDialog({ sessionId, onChanged, onClose }: DiscussionDialogProps) {
  const t = useTranslations("components.discussion.discussionDialog");
  const titleId = useId();
  const state = useDiscussionDialog(sessionId, onChanged, onClose);
  const { detail, error, busy, editingId } = state;
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true });

  useEffect(() => {
    // Capture trên window → chạy trước Esc của side-panel bên dưới. Đang sửa 1 US → Esc chỉ đóng ô sửa (ô sửa tự xử lý).
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape" || editingId !== null || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      if (busy === null) onClose();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [busy, editingId, onClose]);

  if (typeof document === "undefined") return null;

  const stories = detail ? [...detail.stories].sort((a, b) => a.position - b.position) : [];
  const selected = new Set(state.selectedIds);

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/30 px-4 py-6"
      onMouseDown={busy === null && editingId === null ? onClose : undefined}>
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-busy={!detail && !error}
        onMouseDown={(e) => e.stopPropagation()}
        className="flex max-h-full w-full max-w-3xl flex-col rounded-xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t("traoDoiVoiClaude")}</p>
            <h2 id={titleId} className="truncate text-[15px] font-semibold text-slate-900">
              {detail?.title ?? (error ? t("khongMoDuocPhien") : t("dangMo"))}
            </h2>
            {detail && <DetailMeta detail={detail} />}
          </div>
          <button type="button" onClick={onClose} disabled={busy !== null} aria-label={t("dong")}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50">
            <X size={16} strokeWidth={2} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {error && <p role="alert" className="px-5 py-6 text-[13px] text-red-600">{error}</p>}
          {!detail && !error && (
            <div className="space-y-2 px-5 py-6" aria-hidden>
              {[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-lg bg-slate-100" />)}
            </div>
          )}
          {detail && (
            <>
              <DiscussionSummary summaryMd={detail.summaryMd} />
              <ul aria-label={t("danhSachUS")} className="divide-y divide-slate-100 border-t border-slate-200/70">
                {stories.map((story) => (
                  <DiscussionStoryRow key={story.id} story={story} canDecide={detail.canDecide}
                    selected={selected.has(story.id)} editing={editingId === story.id} saving={state.savingId === story.id}
                    onToggle={state.toggle} onEdit={state.setEditingId} onSave={state.saveStory} />
                ))}
              </ul>
              {stories.length === 0 && <p className="px-5 py-6 text-[13px] text-slate-500">{t("phienNayChuaCoUS")}</p>}
            </>
          )}
        </div>

        {detail && (
          <DiscussionDialogFooter canDecide={detail.canDecide} selectedCount={state.selectedIds.length}
            pendingCount={state.pendingCount} allSelected={state.allSelected} busy={busy} onToggleAll={state.toggleAll}
            onAdd={() => void state.decide("add")} onDrop={() => void state.decide("drop")} onHide={() => void state.hide()}
            onClose={onClose} />
        )}
      </div>
    </div>,
    document.body,
  );
}
