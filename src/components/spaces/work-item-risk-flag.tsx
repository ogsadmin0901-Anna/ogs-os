"use client";

// Cờ rủi ro trong khung chi tiết việc (EXC-1553, bản 2 EXC-1786): gắn cờ phải ghi "Rủi ro là gì?" (1–500 ký tự), ai xem việc
// cũng đọc được mô tả; người sửa được việc thấy "Sửa" / "Gỡ cờ". Panel chỉ dùng cho Story / Task (usesRiskFlag).

import { useState, type ReactNode } from "react";
import { Flag } from "lucide-react";
import { updateWorkItem } from "@/actions/work-items";
import { toastActionError } from "@/lib/toast-helpers";
import { AutoGrowTextarea } from "@/components/ui/auto-grow-textarea";
import {
  isValidRiskNote,
  RISK_FLAG_OFF_LABEL,
  RISK_FLAG_ON_LABEL,
  RISK_NOTE_EMPTY_LABEL,
  RISK_NOTE_MAX,
  riskNoteLength,
} from "@/lib/work-item-risk-model";

const SAVE_FAILED = "Chưa lưu được cờ rủi ro — thử lại";

/**
 * Render-prop: `aside` = nút / nhãn cờ ở đầu mục Mô tả, `block` = mô tả rủi ro hoặc ô nhập (đặt trên nội dung Mô tả).
 * Lưu lỗi → giữ nguyên chữ đang nhập + báo lỗi. readOnly → chỉ đọc (không nút); server vẫn kiểm quyền sửa việc.
 */
export function WorkItemRiskFlag({ workItemId, initialAtRisk, initialRiskNote, readOnly, onSaved, children }: {
  workItemId: string;
  initialAtRisk: boolean;
  initialRiskNote: string | null;
  readOnly: boolean;
  /** Lưu xong — kèm cờ / mô tả mới để danh sách đang mở (Calendar) vá tại chỗ (EXC-1885). */
  onSaved?: (saved: { atRisk: boolean; riskNote: string | null }) => void;
  children: (parts: { aside: ReactNode; block: ReactNode }) => ReactNode;
}) {
  const [atRisk, setAtRisk] = useState(initialAtRisk);
  const [note, setNote] = useState(initialRiskNote);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);

  function startEdit() {
    if (readOnly) return;
    setDraft(note ?? "");
    setEditing(true);
  }

  async function save() {
    if (readOnly || saving || !isValidRiskNote(draft)) return;
    setSaving(true);
    try {
      // Chưa có cờ → gắn cờ kèm mô tả; đã có → chỉ sửa mô tả.
      await updateWorkItem(workItemId, atRisk ? { riskNote: draft } : { atRisk: true, riskNote: draft });
      setAtRisk(true);
      setNote(draft.trim());
      setEditing(false);
      onSaved?.({ atRisk: true, riskNote: draft.trim() });
    } catch (err) {
      toastActionError(err, SAVE_FAILED);
    } finally {
      setSaving(false);
    }
  }

  async function removeFlag() {
    if (readOnly || saving) return;
    setSaving(true);
    try {
      await updateWorkItem(workItemId, { atRisk: false });
      setAtRisk(false);
      setNote(null);
      setEditing(false);
      onSaved?.({ atRisk: false, riskNote: null });
    } catch (err) {
      toastActionError(err, SAVE_FAILED);
    } finally {
      setSaving(false);
    }
  }

  const aside: ReactNode = atRisk ? (
    <span className="inline-flex h-7 items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2 text-[12px] font-medium text-red-700">
      <Flag size={13} strokeWidth={2.2} className="fill-red-500 text-red-600" aria-hidden />
      {RISK_FLAG_ON_LABEL}
    </span>
  ) : readOnly || editing ? null : (
    <button
      type="button"
      onClick={startEdit}
      title="Đánh dấu việc này đang có rủi ro"
      className="inline-flex h-7 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2 text-[12px] font-medium text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-700"
    >
      <Flag size={13} strokeWidth={2.2} aria-hidden />
      {RISK_FLAG_OFF_LABEL}
    </button>
  );

  let block: ReactNode = null;
  if (editing && !readOnly) {
    const length = riskNoteLength(draft);
    const tooLong = length > RISK_NOTE_MAX;
    block = (
      <div className="mb-3 space-y-1.5">
        <label htmlFor={`risk-note-${workItemId}`} className="block text-[12px] font-medium text-slate-700">Rủi ro là gì?</label>
        <AutoGrowTextarea
          id={`risk-note-${workItemId}`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape" && !saving) setEditing(false); }}
          minRows={2}
          autoFocus
          disabled={saving}
          placeholder="Vd: Chờ đối tác gửi tài liệu, có thể trễ hạn 1 tuần"
          className="w-full resize-none rounded-md border border-slate-300 px-2.5 py-2 text-[13px] text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
        />
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={save}
            disabled={saving || !isValidRiskNote(draft)}
            className="h-8 rounded-md bg-blue-600 px-3 text-[12px] font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? "Đang lưu…" : "Lưu"}
          </button>
          <button type="button" onClick={() => setEditing(false)} disabled={saving} className="text-[12px] text-slate-500 hover:text-slate-700">
            Huỷ
          </button>
          <span className={`ml-auto text-[11px] tabular-nums ${tooLong ? "font-medium text-red-600" : "text-slate-400"}`} aria-live="polite">
            {length}/{RISK_NOTE_MAX}
          </span>
        </div>
      </div>
    );
  } else if (atRisk) {
    block = (
      <div className="mb-3 border-l-2 border-red-300 pl-3">
        <p className={`whitespace-pre-wrap break-words text-[13px] ${note ? "text-slate-700" : "italic text-slate-400"}`}>
          {note || RISK_NOTE_EMPTY_LABEL}
        </p>
        {!readOnly && (
          <div className="mt-1 flex items-center gap-3 text-[12px]">
            <button type="button" onClick={startEdit} disabled={saving} className="font-medium text-blue-600 hover:text-blue-700 disabled:opacity-50">Sửa</button>
            <button type="button" onClick={removeFlag} disabled={saving} className="font-medium text-red-600 hover:text-red-700 disabled:opacity-50">
              {saving ? "Đang gỡ…" : "Gỡ cờ"}
            </button>
          </div>
        )}
      </div>
    );
  }

  return <>{children({ aside, block })}</>;
}
