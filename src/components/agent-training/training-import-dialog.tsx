"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { CustomSelect } from "@/components/custom-select";
import { commitImport, previewImport } from "@/actions/agent-training";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { actionErrorMessage } from "@/lib/action-error";
import { titleKey } from "@/lib/agent/memory-model";
import { draftIssues, duplicateTitles, type ImportDraft } from "@/lib/agent-training/import";
import { STATUS_LABEL, type ExistingTitle, type ImportDefaults, type MemoryKind, type TrainingSpace } from "@/lib/agent-training/types";
import { cn } from "@/lib/utils";
import { ImportItemRow } from "./import-item-row";
import { FOCUS, KIND_OPTIONS, PRIMARY_BUTTON, RolePicker, SECONDARY_BUTTON, TEXTAREA, scopeOptions } from "./training-ui";

// Hộp "Nhập file": dán nội dung hoặc chọn file .md → tách theo tiêu đề "##" (lib/agent-training/import.ts) → xem trước, sửa / bỏ
// từng mục, chọn vai / loại / phạm vi mặc định → lưu thành Chờ duyệt. Có lỗi / trùng tên thì chưa cho lưu.

/** File đọc tối đa (byte) — ~300 mục. */
const FILE_MAX_BYTES = 1024 * 1024;

const EXAMPLE = `## [Luôn đưa] [Quy ước] Báo lỗi trong server action
> Dùng ActionError, không throw Error thường
Server ném ActionError("…"); màn hình hiện lỗi bằng actionErrorMessage.

## [Bài học] Kiểm quyền trước khi sửa dữ liệu
Mọi thao tác ghi phải kiểm người dùng có quyền trong space đó.`;

interface Item {
  uid: number;
  draft: ImportDraft;
}

interface TrainingImportDialogProps {
  spaces: TrainingSpace[];
  initialDefaults: ImportDefaults;
  onClose: () => void;
  onSaved: (count: number) => void;
}

export function TrainingImportDialog({ spaces, initialDefaults, onClose, onSaved }: TrainingImportDialogProps) {
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [defaults, setDefaults] = useState<ImportDefaults>(initialDefaults);
  const [items, setItems] = useState<Item[] | null>(null);
  const [existing, setExisting] = useState<ExistingTitle[]>([]);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !busy) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const problems = useMemo(() => {
    if (!items) return [];
    const drafts = items.map((i) => i.draft);
    const dupIndexes = new Set(duplicateTitles(drafts).flatMap((d) => d.indexes));
    return drafts.map((draft, i) => {
      const list = draftIssues(draft);
      if (dupIndexes.has(i)) list.push("Trùng tên với mục khác trong file");
      const key = titleKey(draft.title);
      const inStore = existing.find((e) => e.key === key && e.spaceId === defaults.spaceId);
      if (inStore) list.push(`Đã có mục cùng tên (${STATUS_LABEL[inStore.status]}) — bỏ mục này hoặc đổi tên`);
      return list;
    });
  }, [items, existing, defaults.spaceId]);

  const blocked = problems.filter((p) => p.length > 0).length;
  const storeDupUids = items?.filter((it) => existing.some((e) => e.key === titleKey(it.draft.title) && e.spaceId === defaults.spaceId)).map((it) => it.uid) ?? [];

  async function pickFile(file: File | undefined) {
    if (!file) return;
    if (file.size > FILE_MAX_BYTES) {
      toast.error("File quá lớn (tối đa 1 MB) — tách thành nhiều file");
      return;
    }
    setText(await file.text());
    setFileName(file.name);
  }

  async function preview() {
    setBusy(true);
    try {
      const res = await previewImport(text, defaults);
      setItems(res.items.map((draft, uid) => ({ uid, draft })));
      setExisting(res.existing);
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không đọc được nội dung"));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!items) return;
    setBusy(true);
    try {
      const res = await commitImport(
        items.map((i) => i.draft),
        defaults,
      );
      onSaved(res.created);
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không lưu được, thử lại"));
      setBusy(false);
    }
  }

  const update = (uid: number, draft: ImportDraft) => setItems((list) => list?.map((it) => (it.uid === uid ? { uid, draft } : it)) ?? null);
  const remove = (uids: number[]) => setItems((list) => list?.filter((it) => !uids.includes(it.uid)) ?? null);

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/30 p-4" onClick={busy ? undefined : onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="training-import-title"
        className="flex max-h-[92vh] w-full max-w-4xl flex-col rounded-xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="training-import-title" className="text-[16px] font-bold text-slate-900">
              Nhập kiến thức từ file
            </h2>
            <p className="text-[12px] text-slate-500">Mỗi mục bắt đầu bằng một dòng “## Tiêu đề”. Các mục được lưu ở Chờ duyệt — duyệt xong agent mới dùng.</p>
          </div>
          <button type="button" disabled={busy} onClick={onClose} aria-label="Đóng" className={cn("rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30", FOCUS)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        {items === null ? (
          <div className="flex-1 space-y-3 overflow-y-auto px-6 py-5">
            <div className="flex flex-wrap items-center gap-2">
              <input ref={fileRef} type="file" accept=".md,.markdown,.txt" className="hidden" onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = ""; }} />
              <button type="button" className={SECONDARY_BUTTON} disabled={busy} onClick={() => fileRef.current?.click()}>
                Chọn file .md
              </button>
              <span className="text-[12px] text-slate-500">{fileName ? `Đã đọc ${fileName}` : "hoặc dán nội dung vào ô dưới"}</span>
            </div>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={14}
              placeholder={EXAMPLE}
              aria-label="Nội dung cần nhập"
              className={cn(TEXTAREA, "font-mono text-[12.5px]")}
            />
            <details className="rounded-lg border border-slate-200 px-3 py-2 text-[12px] text-slate-600">
              <summary className="cursor-pointer font-medium text-slate-700">Cách viết file</summary>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>Mỗi ý một mục, bắt đầu bằng dòng <code>## Tiêu đề</code>. Ngắn gọn, dưới 4.000 ký tự mỗi mục.</li>
                <li>Dòng đầu tiên bắt đầu bằng <code>&gt;</code> là tóm tắt một câu.</li>
                <li>Thêm <code>[Luôn đưa]</code> trước tiêu đề cho điều cốt lõi agent phải luôn nhớ.</li>
                <li>Chọn loại bằng nhãn trước tiêu đề: [Quyết định], [Quy ước], [Bài học], [Sở thích], [Thuật ngữ], [Ghi chú].</li>
                <li>Ghi chú cho người đọc file đặt trong <code>&lt;!-- … --&gt;</code> sẽ không được nhập.</li>
              </ul>
            </details>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto">
            <div className="space-y-3 border-b border-slate-200 bg-slate-50/60 px-6 py-4">
              <p className="text-[12px] font-semibold uppercase tracking-wider text-slate-500">Áp dụng cho mọi mục</p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className="w-16 text-[12px] font-medium text-slate-500">Vai</span>
                <RolePicker value={defaults.roles} onChange={(roles) => setDefaults((d) => ({ ...d, roles }))} disabled={busy} />
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="flex items-center gap-3">
                  <span className="w-16 shrink-0 text-[12px] font-medium text-slate-500">Loại</span>
                  <div className="min-w-0 flex-1">
                    <CustomSelect size="sm" value={defaults.kind} options={KIND_OPTIONS} disabled={busy} aria-label="Loại cho mục không ghi loại" onChange={(v) => setDefaults((d) => ({ ...d, kind: v as MemoryKind }))} />
                  </div>
                </label>
                <label className="flex items-center gap-3">
                  <span className="w-16 shrink-0 text-[12px] font-medium text-slate-500">Phạm vi</span>
                  <div className="min-w-0 flex-1">
                    <CustomSelect size="sm" value={defaults.spaceId ?? ""} options={scopeOptions(spaces)} disabled={busy} aria-label="Phạm vi" onChange={(v) => setDefaults((d) => ({ ...d, spaceId: v || null }))} />
                  </div>
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 px-6 py-3 text-[13px]">
              <span className="font-semibold text-slate-800">{items.length} mục</span>
              {blocked > 0 && <span className="font-medium text-red-700">{blocked} mục cần sửa hoặc bỏ</span>}
              {storeDupUids.length > 0 && (
                <button type="button" disabled={busy} onClick={() => remove(storeDupUids)} className={cn("font-medium text-blue-700 hover:underline", FOCUS, "rounded")}>
                  Bỏ {storeDupUids.length} mục đã có
                </button>
              )}
            </div>
            {items.length === 0 ? (
              <p className="px-6 pb-6 text-[13px] text-slate-500">Đã bỏ hết mục. Quay lại để dán nội dung khác.</p>
            ) : (
              <ul className="divide-y divide-slate-100 border-t border-slate-100">
                {items.map((it, i) => (
                  <ImportItemRow
                    key={it.uid}
                    index={i}
                    draft={it.draft}
                    defaultKind={defaults.kind}
                    problems={problems[i] ?? []}
                    disabled={busy}
                    onChange={(draft) => update(it.uid, draft)}
                    onRemove={() => remove([it.uid])}
                  />
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-6 py-3">
          {items === null ? (
            <>
              <button type="button" onClick={onClose} disabled={busy} className={SECONDARY_BUTTON}>
                Huỷ
              </button>
              <button type="button" onClick={preview} disabled={busy || !text.trim()} className={PRIMARY_BUTTON}>
                {busy ? "Đang đọc…" : "Xem trước"}
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => setItems(null)} disabled={busy} className={cn(SECONDARY_BUTTON, "mr-auto")}>
                Quay lại
              </button>
              <button type="button" onClick={save} disabled={busy || items.length === 0 || blocked > 0} className={PRIMARY_BUTTON}>
                {busy ? "Đang lưu…" : `Lưu ${items.length} mục (chờ duyệt)`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
