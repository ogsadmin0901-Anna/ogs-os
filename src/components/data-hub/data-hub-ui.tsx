"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { OS_ACTION_CLASS } from "@/components/os/os-ui";
import { BTN_DANGER, BTN_GHOST } from "@/components/finance/finance-ui";
import { useDataHubT } from "@/components/data-hub/data-hub-locale";
import type { TaskRefView } from "@/lib/data-hub/data-hub-types";
import { cn } from "@/lib/utils";

// Mảnh giao diện dùng chung của Data Hub (OGS-83). Hộp thoại / ô form / chạy action dùng lại finance-ui (FinModal, TextField…).

export { BTN_DANGER, BTN_GHOST };

/** Chân hộp thoại: Hủy + nút chính (chữ theo ngôn ngữ trang). */
export function DhModalFooter({
  busy,
  onClose,
  onSave,
  saveLabel,
  danger,
  disabled,
}: {
  busy: boolean;
  onClose: () => void;
  onSave: () => void;
  saveLabel?: string;
  danger?: boolean;
  disabled?: boolean;
}) {
  const { t } = useDataHubT();
  return (
    <>
      <button type="button" onClick={onClose} disabled={busy} className={BTN_GHOST}>
        {t("common.cancel")}
      </button>
      <button
        type="button"
        onClick={onSave}
        disabled={busy || disabled}
        className={danger ? cn(OS_ACTION_CLASS, "bg-red-600 hover:bg-red-700") : OS_ACTION_CLASS}
      >
        {busy ? t("common.saving") : (saveLabel ?? t("common.save"))}
      </button>
    </>
  );
}

/** Mã việc: có quyền xem → link + tên; không có quyền → chỉ mã (xám) + chú thích. */
export function TaskRefText({ task }: { task: TaskRefView | null }) {
  const { t } = useDataHubT();
  if (!task) return <span className="text-slate-400">—</span>;
  if (!task.href) {
    return (
      <span className="text-slate-500" title={t("ag.hiddenTask")}>
        {task.code}
      </span>
    );
  }
  return (
    <Link href={task.href} className="text-[#377301] underline-offset-2 hover:underline" title={task.title ?? undefined}>
      <span className="font-medium">{task.code}</span>
      {task.title && <span className="ml-1 text-slate-600">{task.title.length > 60 ? `${task.title.slice(0, 60)}…` : task.title}</span>}
    </Link>
  );
}

/** Chữ nhiều dòng (giữ xuống dòng); rỗng → "—". */
export function MultilineText({ text, className }: { text: string | null | undefined; className?: string }) {
  if (!text) return <span className="text-slate-400">—</span>;
  return <span className={cn("whitespace-pre-wrap break-words", className)}>{text}</span>;
}

/** Ô công thức nội bộ: không có quyền → "Ẩn theo quyền" (máy chủ đã không gửi công thức). */
export function FormulaText({ formula, hidden }: { formula: string | null; hidden: boolean }) {
  const { t } = useDataHubT();
  if (hidden) {
    return (
      <span data-formula-hidden className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
        {t("kpi.hiddenFormula")}
      </span>
    );
  }
  if (!formula) return <span className="text-slate-400">—</span>;
  return <code className="whitespace-pre-wrap break-words rounded bg-[#F3F6F4] px-1.5 py-0.5 text-[11px] text-slate-800">{formula}</code>;
}

/** Dòng chú thích nhỏ dưới tiêu đề khối. */
export function Hint({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-[11px] text-slate-500", className)}>{children}</p>;
}
