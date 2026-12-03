"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import { Lock, X } from "lucide-react";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal, MODAL_INPUT, MODAL_TEXTAREA, ModalField } from "@/components/goals/goal-modal";
import { PROPOSAL_DESCRIPTION_MAX } from "@/lib/intake-brief";
import { WORK_ITEM_TITLE_MAX } from "@/lib/work-item-title";
import type { ProposeDraft } from "./use-work-item-intake";
import type { IntakeEpic, IntakeRef, IntakeWorkItemType } from "./types";

interface WorkItemIntakeProposeDialogProps {
  /** Chỉ loại vào Discovery được (isProposableTypeName) — đề xuất luôn là Story (hoặc loại đầu tiên). */
  types: IntakeWorkItemType[];
  /** Gắn sẵn theo bộ lọc đang bật của tab (Epic / 1 sản phẩm); bấm × để bỏ gắn cho đề xuất này. */
  defaultEpic: IntakeEpic | null;
  defaultProduct: IntakeRef | null;
  /** Gửi 1 đề xuất (lạc quan; true = server nhận). */
  onPropose: (draft: ProposeDraft) => Promise<boolean>;
  onClose: () => void;
}

interface ProposeForm {
  title: string;
  description: string;
}

type SubmitMode = "close" | "continue";

const EMPTY_FORM: ProposeForm = { title: "", description: "" };
const TITLE_REQUIRED = "Nhập tên User Story";
const FORM_ID = "intake-propose-form";
const BTN_OUTLINE =
  "inline-flex h-9 items-center justify-center rounded-md border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50";
const KBD = "rounded border border-slate-200 bg-slate-50 px-1 py-px font-sans text-[11px] font-medium text-slate-600";
const CHIP_REMOVE =
  "flex h-4 w-4 shrink-0 items-center justify-center rounded transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500";

/** Loại của đề xuất: "Story" (không phân biệt hoa thường) nếu có, không thì loại đầu tiên. */
function proposalType(types: IntakeWorkItemType[]): IntakeWorkItemType | undefined {
  return types.find((t) => t.name.trim().toLowerCase() === "story") ?? types[0];
}

function isBlank(form: ProposeForm): boolean {
  return !form.title.trim() && !form.description.trim();
}

interface AttachChipProps {
  /** "Gắn vào Epic" / "Gắn vào sản phẩm". */
  label: string;
  name: string;
  /** Nhãn đọc màn hình của nút ×. */
  removeLabel: string;
  tone: "epic" | "product";
  title?: string;
  onRemove: () => void;
}

/** Ghi chú "Gắn vào Epic X ×" — đề xuất nhận Epic / sản phẩm theo bộ lọc đang bật. */
function AttachChip({ label, name, removeLabel, tone, title, onRemove }: AttachChipProps) {
  const toneClass = tone === "epic"
    ? "border-violet-200 bg-violet-50 text-violet-800 [&_button:hover]:bg-violet-100"
    : "border-slate-200 bg-slate-50 text-slate-700 [&_button:hover]:bg-slate-200/70";
  return (
    <span title={title} className={`inline-flex h-6 max-w-full items-center gap-1 rounded-md border pl-2 pr-1 text-[12px] ${toneClass}`}>
      <span className="truncate">{label} <strong className="font-semibold">{name}</strong></span>
      <button type="button" onClick={onRemove} aria-label={removeLabel} className={CHIP_REMOVE}>
        <X size={12} strokeWidth={2.25} aria-hidden />
      </button>
    </span>
  );
}

/**
 * Hộp "Đề xuất User Story" của tab Discovery (portal, khung GoalModal): chỉ Tên (bắt buộc) + Mô tả (tuỳ chọn, chữ thuần —
 * server dựng thành các đoạn). Loại = Story; Epic / sản phẩm gắn LẶNG theo bộ lọc đang bật (ghi chú nhỏ, × để bỏ).
 * Enter (ô Tên) = Đề xuất (đóng hộp) · Ctrl/⌘ + Enter = Đề xuất & tạo tiếp (giữ chỗ gắn, focus Tên).
 * Mount khi mở (state mới mỗi lần; GoalModal trả focus về nút mở khi đóng).
 */
export function WorkItemIntakeProposeDialog({ types, defaultEpic, defaultProduct, onPropose, onClose }: WorkItemIntakeProposeDialogProps) {
  const uid = useId();
  const fid = (key: string) => `${uid}-${key}`;
  const titleRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<ProposeForm>(EMPTY_FORM);
  const [epic, setEpic] = useState<IntakeEpic | null>(defaultEpic);
  const [chosenProduct, setChosenProduct] = useState<IntakeRef | null>(defaultProduct);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [createdCount, setCreatedCount] = useState(0);

  const type = proposalType(types);
  // Epic đã gắn sản phẩm → sản phẩm theo Epic (server cũng làm vậy).
  const product = epic?.product ?? chosenProduct;
  const showProductChip = chosenProduct !== null && !epic?.product;

  const set = (key: keyof ProposeForm) => (value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (key === "title") setTitleError(null);
  };

  function draftOf(current: ProposeForm): ProposeDraft | null {
    const title = current.title.trim();
    if (!title || !type) return null;
    return { title, type, epic, product, description: current.description };
  }

  async function submit(mode: SubmitMode) {
    if (busy) return;
    const draft = draftOf(form);
    if (!draft) {
      setTitleError(TITLE_REQUIRED);
      titleRef.current?.focus();
      return;
    }
    if (mode === "continue") {
      // Lạc quan: dòng tạm hiện ngay, hộp trống để gõ mục tiếp; lỗi → trả lại nội dung nếu chưa gõ gì mới.
      const snapshot = form;
      setForm(EMPTY_FORM);
      titleRef.current?.focus();
      const ok = await onPropose(draft);
      if (ok) setCreatedCount((n) => n + 1);
      else setForm((current) => (isBlank(current) ? snapshot : current));
      return;
    }
    setBusy(true);
    const ok = await onPropose(draft);
    setBusy(false);
    if (ok) onClose();
  }

  function onFormKeyDown(e: React.KeyboardEvent<HTMLFormElement>) {
    if (e.key !== "Enter" || e.defaultPrevented || e.nativeEvent.isComposing) return;
    if (e.metaKey || e.ctrlKey) {
      e.preventDefault();
      void submit("continue");
    }
  }

  const subtitle = createdCount > 0
    ? <span role="status">Đã đề xuất {createdCount} mục — nhập mục tiếp theo hoặc đóng hộp.</span>
    : "Vào mục Cần quyết định — chưa vào Backlog cho tới khi được chọn Làm ngay.";

  return (
    <GoalModal open onClose={onClose} width="max-w-lg" title="Đề xuất User Story" subtitle={subtitle}
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <p className="mr-auto hidden items-center gap-1 text-[12px] text-slate-500 md:flex">
            <kbd className={KBD}>Enter</kbd> đề xuất
            <span aria-hidden className="px-0.5 text-slate-300">·</span>
            <kbd className={KBD}>Ctrl/⌘ Enter</kbd> tạo tiếp
          </p>
          <button type="button" onClick={onClose} className={BTN_SECONDARY}>Huỷ</button>
          <button type="button" onClick={() => void submit("continue")} disabled={busy} aria-keyshortcuts="Control+Enter Meta+Enter"
            title="Ctrl/⌘ + Enter" className={BTN_OUTLINE}>
            Đề xuất &amp; tạo tiếp
          </button>
          <button type="submit" form={FORM_ID} disabled={busy} className={`${BTN_PRIMARY} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1`}>
            {busy ? "Đang đề xuất…" : "Đề xuất"}
          </button>
        </div>
      }>
      <form id={FORM_ID} noValidate onKeyDown={onFormKeyDown} className="space-y-4"
        onSubmit={(e) => { e.preventDefault(); void submit("close"); }}>
        <ModalField label="Tên User Story" htmlFor={fid("title")} required>
          <input ref={titleRef} id={fid("title")} autoFocus value={form.title} maxLength={WORK_ITEM_TITLE_MAX}
            onChange={(e) => set("title")(e.target.value)} aria-required="true" aria-invalid={titleError !== null}
            aria-describedby={titleError ? fid("title-error") : undefined}
            placeholder="VD: Chủ sân xem doanh thu theo từng sân"
            className={`${MODAL_INPUT} ${titleError ? "border-red-300 focus:border-red-400 focus:ring-red-500/15" : ""}`} />
          {titleError && <p id={fid("title-error")} role="alert" className="text-[12px] font-medium text-red-600">{titleError}</p>}
        </ModalField>

        <div className="space-y-1.5">
          <label htmlFor={fid("description")} className="flex items-baseline gap-1.5 text-[12px] font-medium text-slate-600">
            Mô tả
            <span className="text-[11px] font-normal text-slate-500">tuỳ chọn</span>
          </label>
          <textarea id={fid("description")} rows={5} value={form.description} maxLength={PROPOSAL_DESCRIPTION_MAX}
            onChange={(e) => set("description")(e.target.value)}
            placeholder="Ai cần, đang vướng ở đâu, làm xong thì được gì…" className={MODAL_TEXTAREA} />
        </div>

        {(epic || showProductChip) && (
          <div className="flex flex-wrap items-center gap-1.5" aria-label="Đề xuất sẽ gắn vào" role="group">
            {epic && (
              <AttachChip label="Gắn vào Epic" name={epic.title} removeLabel={`Bỏ gắn Epic ${epic.title}`} tone="epic"
                title={epic.product ? `Sản phẩm theo Epic: ${epic.product.name}` : undefined} onRemove={() => setEpic(null)} />
            )}
            {showProductChip && chosenProduct && (
              <AttachChip label="Gắn vào sản phẩm" name={chosenProduct.name} removeLabel={`Bỏ gắn sản phẩm ${chosenProduct.name}`}
                tone="product" onRemove={() => setChosenProduct(null)} />
            )}
          </div>
        )}
      </form>
    </GoalModal>
  );
}

interface ProposeUnavailableNoteProps {
  spaceId: string;
  canCreate: boolean;
  hasTypes: boolean;
}

/** Dòng báo đầu mục "Cần quyết định" khi KHÔNG đề xuất được (không có quyền / space chưa có loại Story/Task). */
export function ProposeUnavailableNote({ spaceId, canCreate, hasTypes }: ProposeUnavailableNoteProps) {
  if (!canCreate) {
    return (
      <p className="flex items-center gap-1.5 border-b border-slate-100 px-2 py-2.5 text-[12px] text-slate-500 sm:gap-2 sm:px-3">
        <span className="flex w-4 shrink-0 justify-center"><Lock size={12} strokeWidth={2} aria-hidden /></span>
        Bạn không có quyền đề xuất ở space này.
      </p>
    );
  }
  if (!hasTypes) {
    return (
      <p className="border-b border-slate-100 px-3 py-2.5 text-[12px] text-slate-500 sm:px-4">
        Space chưa có loại Story/Task —{" "}
        <Link href={`/spaces/${spaceId}/settings`} className="font-medium text-blue-700 hover:underline">thêm ở Settings › Work Types</Link>.
      </p>
    );
  }
  return null;
}
