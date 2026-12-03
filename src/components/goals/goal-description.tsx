"use client";

import { useState } from "react";
import { RichTextEditor } from "@/components/rich-text-editor";
import { useGoalSave } from "@/components/goals/use-goal-save";

/** Mô tả goal — nút "Sửa" riêng (không bọc nội dung trong <button> → link bên trong vẫn bấm được). */
export function GoalDescription({ goalId, value, canEdit }: { goalId: string; value: string | null; canEdit: boolean }) {
  const { save, saving } = useGoalSave(goalId);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const saved = value ?? "";
  const dirty = draft !== saved;

  function startEdit() {
    setDraft(saved);
    setEditing(true);
  }

  async function handleSave() {
    if (await save({ description: draft.trim() ? draft : null }, "Đã lưu mô tả")) setEditing(false);
  }

  if (editing) {
    return (
      <div>
        <div className="rounded-lg border border-slate-200 bg-white">
          <RichTextEditor value={draft} onChange={setDraft} autoFocus placeholder="Vì sao goal này quan trọng, thế nào là đạt…" upload={{ kind: "goal", entityId: goalId }} />
        </div>
        <div className="mt-2 flex items-center gap-2">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || !dirty}
            className="inline-flex h-8 items-center rounded-md bg-blue-600 px-3 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? "Đang lưu…" : "Lưu"}
          </button>
          <button
            type="button"
            onClick={() => { setDraft(saved); setEditing(false); }}
            className="h-8 rounded-md px-2 text-[12px] font-medium text-slate-600 hover:bg-slate-100"
          >
            Huỷ
          </button>
        </div>
      </div>
    );
  }

  if (!saved) {
    return canEdit ? (
      <button
        type="button"
        onClick={startEdit}
        className="-mx-2 block w-[calc(100%+1rem)] rounded-lg border border-dashed border-slate-200 px-2 py-3 text-left text-[13px] text-slate-500 transition-colors hover:border-slate-300 hover:bg-slate-50"
      >
        Thêm mô tả…
      </button>
    ) : (
      <p className="text-[13px] text-slate-500">Chưa có mô tả.</p>
    );
  }

  return (
    <div className="group relative">
      <div className="text-[13px] text-slate-700">
        <RichTextEditor value={saved} readOnly />
      </div>
      {canEdit && (
        <button
          type="button"
          onClick={startEdit}
          className="mt-1.5 inline-flex h-7 items-center rounded-md px-2 text-[12px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-800"
        >
          Sửa mô tả
        </button>
      )}
    </div>
  );
}
