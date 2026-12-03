"use client";

import { useState } from "react";
import { toast } from "sonner";
import { createMemoryFile, updateMemoryFile } from "@/actions/corp-memory";
import { actionErrorMessage } from "@/lib/action-error";
import { MEMORY_LIMITS } from "@/lib/corp-memory/model";
import { cn } from "@/lib/utils";
import { MemoryMarkdown } from "./memory-markdown";
import { FIELD, FOCUS, MemoryDialog, PRIMARY_BUTTON, SECONDARY_BUTTON, TEXTAREA } from "./memory-ui";

// Hộp soạn file .md: tên, tóm tắt (để trống → tự lấy đoạn đầu), nội dung (Soạn / Xem trước), ghi chú lần sửa. Tạo mới / tải lên / sửa.

export type EditorTarget =
  | { mode: "create"; folderId: string; folderName: string; source: "manual" | "upload"; name: string; contentMd: string }
  | { mode: "edit"; fileId: string; name: string; summary: string; contentMd: string; updatedAt: string };

interface MemoryEditorDialogProps {
  target: EditorTarget;
  onClose: () => void;
  onSaved: (fileId: string) => void;
}

export function MemoryEditorDialog({ target, onClose, onSaved }: MemoryEditorDialogProps) {
  const [name, setName] = useState(target.name);
  const [summary, setSummary] = useState(target.mode === "edit" ? target.summary : "");
  const [content, setContent] = useState(target.contentMd);
  const [note, setNote] = useState("");
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [busy, setBusy] = useState(false);

  const title =
    target.mode === "edit" ? `Sửa ${target.name}` : target.source === "upload" ? `Tải file lên — ${target.folderName}` : `Thêm file — ${target.folderName}`;

  async function save() {
    if (!name.trim()) {
      toast.error("Nhập tên file");
      return;
    }
    setBusy(true);
    try {
      if (target.mode === "create") {
        const { id } = await createMemoryFile({ folderId: target.folderId, name, contentMd: content, summary, note, source: target.source });
        toast.success("Đã thêm file");
        onSaved(id);
      } else {
        await updateMemoryFile({ id: target.fileId, name, contentMd: content, summary, note, expectedUpdatedAt: target.updatedAt });
        toast.success("Đã lưu");
        onSaved(target.fileId);
      }
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không lưu được file"));
      setBusy(false);
    }
  }

  const tabButton = (value: "write" | "preview", label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === value}
      onClick={() => setTab(value)}
      className={cn("rounded-md px-3 py-1 text-[12px] font-semibold transition-colors", FOCUS, tab === value ? "bg-white text-blue-700 shadow-sm" : "text-slate-600 hover:text-slate-900")}
    >
      {label}
    </button>
  );

  return (
    <MemoryDialog
      title={title}
      size="xl"
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={SECONDARY_BUTTON} onClick={onClose} disabled={busy}>
            Huỷ
          </button>
          <button type="button" className={PRIMARY_BUTTON} onClick={save} disabled={busy} aria-busy={busy || undefined}>
            {busy ? "Đang lưu…" : "Lưu"}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-[12px] font-medium text-slate-500">Tên file</span>
            <input className={FIELD} value={name} onChange={(e) => setName(e.target.value)} maxLength={MEMORY_LIMITS.fileName} placeholder="Tổng quan.md" />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-medium text-slate-500">Tóm tắt 1–2 dòng (để trống: tự lấy đoạn đầu)</span>
            <input className={FIELD} value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={MEMORY_LIMITS.summary} />
          </label>
        </div>
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-slate-500">Nội dung (Markdown)</span>
            <div role="tablist" aria-label="Soạn hoặc xem trước" className="inline-flex rounded-lg bg-slate-100 p-0.5">
              {tabButton("write", "Soạn")}
              {tabButton("preview", "Xem trước")}
            </div>
          </div>
          {tab === "write" ? (
            <textarea
              className={cn(TEXTAREA, "min-h-[45dvh] resize-y")}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              maxLength={MEMORY_LIMITS.content}
              placeholder={"# Tiêu đề\n\nViết nội dung ở đây…"}
              aria-label="Nội dung Markdown"
            />
          ) : (
            <div className="min-h-[45dvh] rounded-lg border border-slate-200 px-3 py-2">
              <MemoryMarkdown content={content} />
            </div>
          )}
          <p className="mt-1 text-right text-[11px] tabular-nums text-slate-500">
            {content.length.toLocaleString("vi-VN")} / {MEMORY_LIMITS.content.toLocaleString("vi-VN")} ký tự
          </p>
        </div>
        <label className="block">
          <span className="mb-1 block text-[12px] font-medium text-slate-500">Ghi chú lần sửa (hiện trong Lịch sử, không bắt buộc)</span>
          <input className={FIELD} value={note} onChange={(e) => setNote(e.target.value)} maxLength={MEMORY_LIMITS.note} placeholder="Vd: cập nhật giá mới" />
        </label>
      </div>
    </MemoryDialog>
  );
}
