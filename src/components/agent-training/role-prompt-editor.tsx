"use client";

import { useId, useMemo, useState } from "react";
import { saveRolePrompt } from "@/actions/agent-role-prompts";
import { actionErrorMessage } from "@/lib/action-error";
import type { AgentRoleName } from "@/lib/agent/memory-model";
import { PROMPT_MAX, PROMPT_NOTE_MAX } from "@/lib/agent/role-prompt-model";
import { parseMarkdown } from "@/lib/agent-training/role-view";
import { cn } from "@/lib/utils";
import { MarkdownBlocks } from "./role-markdown";
import { FIELD, FOCUS, PRIMARY_BUTTON, SECONDARY_BUTTON, TEXTAREA } from "./training-ui";

// Trình soạn file vai trò: Soạn (markdown) · Xem trước, ô ghi chú, Lưu = phiên bản mới đang dùng (lượt chạy kế tiếp dùng ngay).
// actions/agent-role-prompts.ts saveRolePrompt.

type Tab = "edit" | "preview";

interface RolePromptEditorProps {
  role: AgentRoleName;
  /** Nội dung bắt đầu sửa (bản đang dùng, hoặc file gốc agent báo). */
  initial: string;
  onCancel: () => void;
  onSaved: () => void;
}

export function RolePromptEditor({ role, initial, onCancel, onSaved }: RolePromptEditorProps) {
  const [tab, setTab] = useState<Tab>("edit");
  const [content, setContent] = useState(initial);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = { text: useId(), note: useId() };
  const blocks = useMemo(() => (tab === "preview" ? parseMarkdown(content) : []), [tab, content]);
  const tooLong = content.length > PROMPT_MAX;
  const empty = content.trim() === "";

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await saveRolePrompt({ role, contentMd: content, note: note.trim() || null });
      onSaved();
    } catch (err) {
      setError(actionErrorMessage(err, "Không lưu được, thử lại"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-[12px] text-blue-900">
        Lưu xong, lượt chạy kế tiếp của agent dùng bản mới — không cần cài lại. Luật an toàn của bộ chạy (công cụ, quyền, chống chèn lệnh)
        luôn được giữ, không nằm trong phần sửa này.
      </p>
      <div role="tablist" aria-label="Soạn hoặc xem trước" className="inline-flex rounded-lg border border-slate-200 bg-slate-100/70 p-0.5">
        {(["edit", "preview"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={cn(
              "rounded-md px-3 py-1 text-[12px] font-semibold transition-colors",
              FOCUS,
              tab === t ? "bg-white text-blue-700 shadow-sm" : "text-slate-600 hover:text-slate-900",
            )}
          >
            {t === "edit" ? "Soạn" : "Xem trước"}
          </button>
        ))}
      </div>
      {tab === "edit" ? (
        <div>
          <label htmlFor={ids.text} className="sr-only">
            Nội dung file vai trò (markdown)
          </label>
          <textarea
            id={ids.text}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            disabled={busy}
            rows={24}
            spellCheck={false}
            aria-invalid={tooLong || empty}
            className={cn(TEXTAREA, "resize-y font-mono text-[12px] leading-relaxed")}
          />
          <p className={cn("mt-1 text-right text-[11px] tabular-nums", tooLong ? "font-semibold text-red-600" : "text-slate-500")}>
            {content.length.toLocaleString("vi-VN")} / {PROMPT_MAX.toLocaleString("vi-VN")} ký tự
          </p>
        </div>
      ) : (
        <div className="max-h-[560px] overflow-y-auto rounded-lg border border-slate-200 px-3 py-2">
          {empty ? <p className="text-[13px] text-slate-500">Chưa có nội dung.</p> : <MarkdownBlocks blocks={blocks} />}
        </div>
      )}
      <div className="space-y-1">
        <label htmlFor={ids.note} className="text-[12px] font-medium text-slate-600">
          Ghi chú lần sửa <span className="text-slate-400">(không bắt buộc)</span>
        </label>
        <input
          id={ids.note}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={PROMPT_NOTE_MAX}
          disabled={busy}
          placeholder="Sửa gì, vì sao — hiện trong lịch sử"
          className={FIELD}
        />
      </div>
      {error && (
        <p role="alert" className="text-[13px] text-red-600">
          {error}
        </p>
      )}
      <div className="flex items-center justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={busy} className={SECONDARY_BUTTON}>
          Huỷ
        </button>
        <button type="button" onClick={() => void save()} disabled={busy || tooLong || empty} className={PRIMARY_BUTTON}>
          {busy ? "Đang lưu…" : "Lưu bản mới"}
        </button>
      </div>
    </div>
  );
}
