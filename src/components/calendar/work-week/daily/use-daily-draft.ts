"use client";

import { useCallback, useEffect, useState } from "react";
import type { Ymd } from "@/lib/calendar-time";
import type { DailyAttachment } from "@/lib/work-week/types";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";
import { draftKey, parseDraft, sameDraft, type DailyDraft } from "./daily-report-format";

// Nháp báo cáo ngày trên máy (localStorage theo người + ngày) — giữ chữ đang gõ + file đã tải lên khi đổi tab / tải lại,
// xoá khi đã nộp. localStorage có thể ném lỗi (chế độ riêng tư, bị chặn) → bỏ qua, form vẫn chạy bình thường.

function readDraft(t: Translate, key: string): DailyDraft | null {
  try {
    return parseDraft(t, window.localStorage.getItem(key));
  } catch {
    return null;
  }
}

function writeDraft(key: string, draft: DailyDraft | null): void {
  try {
    if (draft) window.localStorage.setItem(key, JSON.stringify(draft));
    else window.localStorage.removeItem(key);
  } catch {
    // không lưu được nháp — không chặn người dùng
  }
}

/**
 * Form báo cáo: khởi tạo từ nháp trên máy (nếu khác bản đã nộp) hoặc từ bản đã nộp. Component dùng hook phải được
 * key theo người + ngày để đổi ngày là tạo lại state. Cập nhật dạng hàm → nhiều file tải xong cùng lúc không đè nhau.
 */
export function useDailyDraft(userId: string, date: Ymd, saved: DailyDraft) {
  const t = useTranslations("components.calendar.workWeek.daily.dailyReportFormat");
  const key = draftKey(userId, date);
  const [baseline, setBaseline] = useState<DailyDraft>(saved);
  const [initial] = useState(() => {
    const local = readDraft(t, key);
    return local && !sameDraft(local, saved) ? { form: local, restored: true } : { form: saved, restored: false };
  });
  const [form, setForm] = useState<DailyDraft>(initial.form);

  // Ghi nháp theo form: giống bản đã nộp → xoá nháp.
  useEffect(() => {
    writeDraft(key, sameDraft(form, baseline) ? null : form);
  }, [key, form, baseline]);

  const setReport = useCallback((report: string) => setForm((f) => ({ ...f, report })), []);
  const addAttachment = useCallback(
    (file: DailyAttachment) => setForm((f) => ({ ...f, attachments: [...f.attachments, file] })),
    [],
  );
  const removeAttachment = useCallback(
    (url: string) => setForm((f) => ({ ...f, attachments: f.attachments.filter((a) => a.url !== url) })),
    [],
  );

  /** Đã lưu lên server → bản mới là mốc (effect xoá nháp). */
  const markSaved = useCallback((next: DailyDraft) => {
    setBaseline(next);
    setForm(next);
  }, []);

  /** Bỏ thay đổi chưa nộp → quay về bản đã nộp. */
  const discard = useCallback(() => setForm(baseline), [baseline]);

  return {
    form,
    setReport,
    addAttachment,
    removeAttachment,
    markSaved,
    discard,
    dirty: !sameDraft(form, baseline),
    restored: initial.restored,
  };
}
