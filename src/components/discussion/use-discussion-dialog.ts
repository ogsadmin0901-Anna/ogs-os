"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { decideDiscussionStories, getDiscussion, hideDiscussion, updateDiscussionStory } from "@/actions/discussions";
import { actionErrorMessage } from "@/lib/action-error";
import type { DecideResult, DiscussionDetail, DiscussionStoryInput, DiscussionStoryView } from "@/lib/discussion/types";
import { decideToast, pendingStoryIds, storyPatch } from "@/lib/discussion/ui-helpers";
import { useTranslations } from "next-intl";

export type DialogBusy = "add" | "drop" | "hide" | null;

/** Ghi kết quả duyệt vào danh sách US đang xem (dùng khi không tải lại được phiên). */
function applyDecideResult(detail: DiscussionDetail, result: DecideResult): DiscussionDetail {
  const added = new Map(result.added.map((a) => [a.storyId, a]));
  const dropped = new Set(result.dropped.map((d) => d.storyId));
  const stories = detail.stories.map((s): DiscussionStoryView => {
    const a = added.get(s.id);
    if (a) return { ...s, status: "ADDED", discovery: { kind: s.discovery?.kind ?? "work_item", label: a.label, href: a.href } };
    return dropped.has(s.id) ? { ...s, status: "DROPPED" } : s;
  });
  return { ...detail, stories, pendingCount: result.pendingLeft };
}

/**
 * Trạng thái hộp duyệt 1 phiên: nạp phiên, chọn US, sửa tại chỗ, đưa vào Discovery / bỏ / ẩn phiên.
 * Hộp được gắn `key` theo id phiên → đổi phiên là dựng lại từ đầu (không cần reset state).
 */
export function useDiscussionDialog(id: string, onChanged: () => void, onClose: () => void) {
  const t = useTranslations("components.discussion.useDiscussionDialog");
  const router = useRouter();
  const [detail, setDetail] = useState<DiscussionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [busy, setBusy] = useState<DialogBusy>(null);

  useEffect(() => {
    let cancelled = false;
    getDiscussion(id)
      .then((d) => { if (!cancelled) setDetail(d); })
      .catch((err: unknown) => { if (!cancelled) setError(actionErrorMessage(err, t("khongMoDuocPhienTrao"))); });
    return () => { cancelled = true; };
  }, [id, t]);

  const pendingIds = detail ? pendingStoryIds(detail.stories) : [];
  const selectedIds = pendingIds.filter((sid) => selected.has(sid));
  const allSelected = pendingIds.length > 0 && selectedIds.length === pendingIds.length;

  const toggle = useCallback((sid: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(sid)) next.delete(sid); else next.add(sid);
      return next;
    });
  }, []);

  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(pendingIds));

  async function decide(kind: "add" | "drop") {
    if (!detail || selectedIds.length === 0 || busy) return;
    setBusy(kind);
    try {
      const result = await decideDiscussionStories({
        sessionId: detail.id,
        add: kind === "add" ? selectedIds : [],
        drop: kind === "drop" ? selectedIds : [],
      });
      const { message, description } = decideToast(result);
      const changed = result.added.length + result.dropped.length > 0;
      (changed ? toast.success : toast.warning)(message, description ? { description, duration: 6000 } : undefined);
      setSelected(new Set());
      // Tải lại phiên (mã + link mục Discovery mới); lỗi → ghi kết quả vừa nhận vào danh sách đang xem.
      const fresh = await getDiscussion(detail.id).catch(() => applyDecideResult(detail, result));
      setDetail(fresh);
      onChanged();
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, kind === "add" ? t("khongDuaDuocVaoDiscovery") : t("khongBoDuocCacMuc")));
    } finally {
      setBusy(null);
    }
  }

  async function hide() {
    if (!detail || busy) return;
    setBusy("hide");
    try {
      await hideDiscussion(detail.id);
      toast.success(t("daAnPhienTraoDoi"));
      onChanged();
      onClose();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongAnDuocPhienTrao")));
      setBusy(null);
    }
  }

  async function saveStory(story: DiscussionStoryView, value: DiscussionStoryInput) {
    const patch = storyPatch(story, value);
    if (!patch) {
      setEditingId(null);
      return;
    }
    setSavingId(story.id);
    try {
      await updateDiscussionStory({ id: story.id, ...patch });
      setDetail((d) => d && { ...d, stories: d.stories.map((s) => (s.id === story.id ? { ...s, ...value } : s)) });
      setEditingId(null);
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongLuuDuocThayDoi")));
    } finally {
      setSavingId(null);
    }
  }

  return {
    detail, error, selectedIds, allSelected, pendingCount: pendingIds.length, editingId, savingId, busy,
    toggle, toggleAll, setEditingId, decide, hide, saveStory,
  };
}
