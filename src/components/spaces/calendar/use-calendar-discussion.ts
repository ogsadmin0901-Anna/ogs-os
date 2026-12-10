"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  addCalendarComment,
  deleteCalendarComment,
  getCalendarDiscussion,
  updateCalendarComment,
} from "@/actions/time-block-comments";
import {
  PENDING_PREFIX,
  withAddedComment,
  withEditedComment,
  withReplacedComment,
  withRestoredComment,
  withoutComment,
  type CalendarDiscussion,
  type DiscussionComment,
  type DiscussionSource,
} from "@/lib/calendar-discussion";
import { errorMessage } from "./calendar-constants";
import { useTranslations } from "next-intl";

// Dữ liệu phần Mô tả + Bình luận của popup Calendar: tải 1 lần khi popup mở (theo khối hoặc theo việc); thêm / sửa / xoá
// bình luận LẠC QUAN (áp ngay, lỗi → trả lại như cũ + toast). Server: src/actions/time-block-comments.ts.

export function discussionKey(source: DiscussionSource): string {
  return "blockId" in source ? `block:${source.blockId}` : `${source.task.kind}:${source.task.id}`;
}

let pendingSeq = 0;

export function useCalendarDiscussion(source: DiscussionSource) {
  const t = useTranslations("components.spaces.calendar.useCalendarDiscussion");
  const key = discussionKey(source);
  const blockId = "blockId" in source ? source.blockId : null;
  const task = "task" in source ? source.task : null;
  const taskKind = task?.kind ?? null;
  const taskId = task?.id ?? null;
  const [data, setData] = useState<CalendarDiscussion | null>(null);
  const [comments, setComments] = useState<DiscussionComment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  /** Key đang hiện — kết quả ghi về muộn của khối / việc trước bị bỏ qua. */
  const keyRef = useRef(key);

  useEffect(() => {
    keyRef.current = key;
    let cancelled = false;
    setData(null);
    setComments([]);
    setError(null);
    const current: DiscussionSource | null = blockId
      ? { blockId }
      : taskKind && taskId
        ? { task: { kind: taskKind, id: taskId } }
        : null;
    if (!current) return;
    getCalendarDiscussion(current)
      .then((next) => {
        if (cancelled) return;
        setData(next);
        setComments(next.kind === "hidden" ? [] : (next.thread?.comments ?? []));
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(err, t("khongTaiDuocMoTa")));
      });
    return () => {
      cancelled = true;
    };
  }, [key, blockId, taskKind, taskId, retryKey, t]);

  const retry = useCallback(() => setRetryKey((n) => n + 1), []);
  const thread = data && data.kind !== "hidden" ? data.thread : null;
  const viewer = data?.viewer ?? null;

  /** Gửi bình luận — true = đã lưu (ô nhập xoá nội dung). */
  const add = useCallback(
    async (body: string): Promise<boolean> => {
      if (!thread || !viewer) return false;
      const startedKey = keyRef.current;
      const now = new Date().toISOString();
      pendingSeq += 1;
      const temp: DiscussionComment = {
        id: `${PENDING_PREFIX}${pendingSeq}`,
        format: "text",
        body: body.trim(),
        createdAt: now,
        updatedAt: null,
        author: viewer,
      };
      setComments((list) => withAddedComment(list, temp));
      try {
        const saved = await addCalendarComment({ target: thread.target, body });
        if (keyRef.current === startedKey) setComments((list) => withReplacedComment(list, temp.id, saved));
        return true;
      } catch (err) {
        if (keyRef.current === startedKey) setComments((list) => withoutComment(list, temp.id));
        toast.error(errorMessage(err, t("khongGuiDuocBinhLuan")));
        return false;
      }
    },
    [t, thread, viewer],
  );

  const edit = useCallback(
    async (comment: DiscussionComment, body: string): Promise<boolean> => {
      const startedKey = keyRef.current;
      setComments((list) => withEditedComment(list, comment.id, body.trim(), new Date().toISOString()));
      try {
        const saved = await updateCalendarComment({ id: comment.id, body });
        if (keyRef.current === startedKey) setComments((list) => withReplacedComment(list, comment.id, saved));
        return true;
      } catch (err) {
        if (keyRef.current === startedKey) setComments((list) => list.map((item) => (item.id === comment.id ? comment : item)));
        toast.error(errorMessage(err, t("khongSuaDuocBinhLuan")));
        return false;
      }
    },
    [t],
  );

  const remove = useCallback(
    async (comment: DiscussionComment): Promise<void> => {
      if (!thread) return;
      const startedKey = keyRef.current;
      setComments((list) => withoutComment(list, comment.id));
      try {
        await deleteCalendarComment({ target: thread.target, id: comment.id });
      } catch (err) {
        if (keyRef.current === startedKey) setComments((list) => withRestoredComment(list, comment));
        toast.error(errorMessage(err, t("khongXoaDuocBinhLuan")));
      }
    },
    [t, thread],
  );

  return { data, comments, error, loading: !data && !error, retry, add, edit, remove };
}
