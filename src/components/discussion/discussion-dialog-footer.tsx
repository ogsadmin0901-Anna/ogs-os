"use client";

import { useState } from "react";
import type { DialogBusy } from "./use-discussion-dialog";

interface DiscussionDialogFooterProps {
  canDecide: boolean;
  selectedCount: number;
  pendingCount: number;
  allSelected: boolean;
  busy: DialogBusy;
  onToggleAll: () => void;
  onAdd: () => void;
  onDrop: () => void;
  onHide: () => void;
  onClose: () => void;
}

type Confirm = "drop" | "hide" | null;

const BTN = "h-8 rounded-md px-3 text-[13px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50";
const BTN_GHOST = `${BTN} border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 active:bg-slate-100`;
const BTN_DANGER = `${BTN} bg-red-600 font-semibold text-white hover:bg-red-700 active:bg-red-800`;
const BTN_PRIMARY = `${BTN} bg-blue-600 font-semibold text-white hover:bg-blue-700 active:bg-blue-800`;

const CONFIRM_TEXT: Record<Exclude<Confirm, null>, (n: number) => string> = {
  drop: (n) => `Bỏ ${n} mục đã chọn? Mục đã bỏ không đưa vào Discovery được nữa.`,
  hide: () => "Ẩn phiên này khỏi danh sách đề xuất? Các mục chưa duyệt sẽ không hiện ở đây nữa.",
};

/** Chân hộp duyệt: chọn tất cả + "Ẩn phiên" · "Bỏ" · "Đưa N mục vào Discovery". Bỏ / Ẩn hỏi lại ngay tại chỗ. */
export function DiscussionDialogFooter({
  canDecide, selectedCount, pendingCount, allSelected, busy, onToggleAll, onAdd, onDrop, onHide, onClose,
}: DiscussionDialogFooterProps) {
  const [confirm, setConfirm] = useState<Confirm>(null);
  const locked = busy !== null;

  if (!canDecide) {
    return (
      <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
        <p className="text-[12px] text-slate-500">Bạn chỉ xem được. Cần quyền tạo mục trong space này để duyệt.</p>
        <button type="button" onClick={onClose} className={BTN_GHOST}>Đóng</button>
      </div>
    );
  }

  if (confirm) {
    const run = confirm === "drop" ? onDrop : onHide;
    return (
      <div role="alertdialog" aria-label="Xác nhận" className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-red-50/40 px-5 py-3">
        <p className="mr-auto text-[13px] text-slate-700">{CONFIRM_TEXT[confirm](selectedCount)}</p>
        <button type="button" autoFocus onClick={() => setConfirm(null)} disabled={locked} className={BTN_GHOST}>Huỷ</button>
        <button type="button" disabled={locked} className={BTN_DANGER}
          onClick={() => { setConfirm(null); run(); }}>
          {confirm === "drop" ? "Bỏ các mục này" : "Ẩn phiên"}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-5 py-3">
      {pendingCount > 0 && (
        <label className="mr-auto flex cursor-pointer items-center gap-2 text-[13px] text-slate-700">
          <input type="checkbox" checked={allSelected} onChange={onToggleAll} disabled={locked}
            className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500" />
          Chọn tất cả ({pendingCount} mục chờ duyệt)
        </label>
      )}
      {pendingCount === 0 && <p className="mr-auto text-[13px] text-slate-500">Đã duyệt hết các mục.</p>}
      <button type="button" onClick={() => setConfirm("hide")} disabled={locked} className={BTN_GHOST}>
        {busy === "hide" ? "Đang ẩn…" : "Ẩn phiên"}
      </button>
      <button type="button" onClick={() => setConfirm("drop")} disabled={locked || selectedCount === 0} className={BTN_GHOST}>
        {busy === "drop" ? "Đang bỏ…" : "Bỏ"}
      </button>
      <button type="button" onClick={onAdd} disabled={locked || selectedCount === 0} className={BTN_PRIMARY}>
        {busy === "add" ? "Đang đưa vào…" : `Đưa ${selectedCount} mục vào Discovery`}
      </button>
    </div>
  );
}
