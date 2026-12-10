"use client";

import { useId, useState, type KeyboardEvent } from "react";
import { CustomSelect } from "@/components/custom-select";
import { DISCUSSION_LIMITS, DISCUSSION_PRIORITIES, type DiscussionPriority, type DiscussionStoryInput } from "@/lib/discussion/types";
import { PRIORITY_LABEL, checkStoryDraft, draftFromStory, type StoryDraft } from "@/lib/discussion/ui-helpers";
import { useTranslations } from "next-intl";

interface DiscussionStoryEditorProps {
  story: DiscussionStoryInput;
  busy: boolean;
  onSave: (value: DiscussionStoryInput) => void;
  onCancel: () => void;
}

const PRIORITY_OPTIONS = DISCUSSION_PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] }));
const FIELD = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-800 placeholder:text-slate-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100";
const LABEL = "text-[12px] font-medium text-slate-600";

/** Sửa 1 US tại chỗ: tiêu đề, nội dung, tiêu chí (mỗi dòng 1 tiêu chí), mức ưu tiên. Esc = huỷ, Ctrl/⌘ + Enter = lưu. */
export function DiscussionStoryEditor({ story, busy, onSave, onCancel }: DiscussionStoryEditorProps) {
  const tlDiscussionPriority = useTranslations("common.discussionPriority");
  const t = useTranslations("components.discussion.discussionStoryEditor");
  const [draft, setDraft] = useState<StoryDraft>(() => draftFromStory(story));
  const [touched, setTouched] = useState(false);
  const ids = { title: useId(), story: useId(), acceptance: useId(), priority: useId(), error: useId() };
  const check = checkStoryDraft(draft);
  const error = touched && !check.ok ? check.error : null;

  const set = (patch: Partial<StoryDraft>) => setDraft((d) => ({ ...d, ...patch }));

  function submit(e: { preventDefault: () => void }) {
    e.preventDefault();
    setTouched(true);
    if (!check.ok || busy) return;
    onSave(check.value);
  }

  function onKeyDown(e: KeyboardEvent<HTMLFormElement>) {
    // Esc đã dùng để đóng menu chọn (CustomSelect gọi preventDefault) → không huỷ ô sửa.
    if (e.key === "Escape" && !e.defaultPrevented) {
      // Chỉ đóng ô sửa — hộp ngoài bỏ qua Esc khi đang sửa.
      e.stopPropagation();
      if (!busy) onCancel();
    } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      submit(e);
    }
  }

  return (
    <form onSubmit={submit} onKeyDown={onKeyDown} className="space-y-2.5 rounded-lg border border-blue-200 bg-blue-50/30 p-3">
      <div className="space-y-1">
        <label htmlFor={ids.title} className={LABEL}>{t("tieuDe")}</label>
        <input id={ids.title} autoFocus value={draft.title} maxLength={DISCUSSION_LIMITS.title}
          onChange={(e) => set({ title: e.target.value })} className={FIELD} />
      </div>
      <div className="space-y-1">
        <label htmlFor={ids.story} className={LABEL}>{t("noiDungLaMuonDe")}</label>
        <textarea id={ids.story} rows={3} value={draft.story} maxLength={DISCUSSION_LIMITS.story}
          onChange={(e) => set({ story: e.target.value })} className={`${FIELD} resize-y`} />
      </div>
      <div className="space-y-1">
        <label htmlFor={ids.acceptance} className={LABEL}>{t("tieuChiChapNhanMoi")}</label>
        <textarea id={ids.acceptance} rows={4} value={draft.acceptanceText}
          onChange={(e) => set({ acceptanceText: e.target.value })} className={`${FIELD} resize-y`} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span id={ids.priority} className={LABEL}>{t("uuTien")}</span>
        <div className="w-32">
          <CustomSelect size="sm" value={draft.priority} options={PRIORITY_OPTIONS.map((o) => ({ ...o, label: tlDiscussionPriority(o.value) }))} aria-labelledby={ids.priority}
            onChange={(v) => set({ priority: v as DiscussionPriority })} />
        </div>
        <span className="flex-1" />
        <button type="button" onClick={onCancel} disabled={busy}
          className="h-8 rounded-md border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50">
          {t("huy")}
        </button>
        <button type="submit" disabled={busy} aria-describedby={error ? ids.error : undefined}
          className="h-8 rounded-md bg-blue-600 px-3 text-[13px] font-semibold text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 disabled:opacity-50">
          {busy ? t("dangLuu") : t("luu")}
        </button>
      </div>
      {error && <p id={ids.error} role="alert" className="text-[12px] text-red-600">{error}</p>}
    </form>
  );
}
