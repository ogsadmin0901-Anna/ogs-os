"use client";

import { useEffect, useId, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { StatusChip, type StatusTone } from "@/components/os/os-ui";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { localizeActionText } from "@/lib/action-error";
import type { OtStatus, OtType } from "@/lib/attendance/ot-model";

// Phần dùng chung của 3 tab OT (OGS-195): gọi API /api/v1/attendance/ot/*, câu lỗi (hiện nguyên câu máy chủ trả về, dịch theo ngôn
// ngữ nếu có trong bảng serverErrors), chip trạng thái, khung hộp thoại (portal ra document.body).

export const OT_BTN_PRIMARY =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-os-primary px-3 text-[13px] font-semibold text-white transition-colors hover:bg-os-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/50 disabled:cursor-not-allowed disabled:opacity-50";
export const OT_BTN_SECONDARY =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-os-line bg-os-surface px-3 text-[13px] font-semibold text-os-ink transition-colors hover:bg-os-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/50 disabled:cursor-not-allowed disabled:opacity-50";

export type OtCallFailure = { ok: false; status: number; message: string | null };
export type OtCallResult<T> = { ok: true; data: T } | OtCallFailure;

/** Gọi API OT; lỗi trả mã HTTP + câu máy chủ (nếu có). Mất mạng → status 0. */
export async function otCall<T>(url: string, init?: { method?: string; body?: unknown }): Promise<OtCallResult<T>> {
  try {
    const res = await fetch(url, {
      method: init?.method ?? "GET",
      cache: "no-store",
      headers: init?.body !== undefined ? { "content-type": "application/json" } : undefined,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    const body = (await res.json().catch(() => null)) as { data?: T; message?: unknown } | null;
    if (res.ok) return { ok: true, data: body?.data as T };
    return { ok: false, status: res.status, message: typeof body?.message === "string" ? body.message : null };
  } catch {
    return { ok: false, status: 0, message: null };
  }
}

/** Câu lỗi cho người dùng: câu máy chủ (đã dịch nếu có) → câu theo mã HTTP. */
export function useOtErrorText(): (fail: OtCallFailure) => string {
  const t = useTranslations("components.attendance.ot");
  return (fail) => {
    if (fail.message) return localizeActionText(fail.message);
    if (fail.status === 401) return t("errorUnauthorized");
    if (fail.status === 403) return t("errorForbidden");
    if (fail.status === 0) return t("errorNetwork");
    return t("errorGeneric");
  };
}

const STATUS_TONE: Record<OtStatus, StatusTone> = {
  pending_mgr: "yellow",
  pending_hr: "yellow",
  pending_ceo: "yellow",
  approved: "green",
  returned: "red",
};

export function OtStatusChip({ status }: { status: OtStatus }) {
  const t = useTranslations("components.attendance.ot.status");
  return <StatusChip label={t(status)} tone={STATUS_TONE[status]} />;
}

export function useOtTypeLabel(): (type: OtType) => string {
  const t = useTranslations("components.attendance.ot.type");
  return (type) => t(type);
}

/** Số giờ: tối đa 2 số lẻ theo ngôn ngữ (2 · 2,5 · 1,33). */
export function formatOtHours(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value);
}

export function OtAlert({ children }: { children: ReactNode }) {
  return (
    <p role="alert" data-ot-error className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-800">
      {children}
    </p>
  );
}

/** Khung hộp thoại: portal ra document.body, khoá focus, Esc / nền mờ để đóng (trừ khi đang gửi). */
export function OtModal({
  open,
  title,
  busy,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  const titleId = useId();
  const panelRef = useFocusTrap<HTMLDivElement>({ active: open });
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (!busy) onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, busy, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-3">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={busy ? undefined : onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative max-h-[92vh] w-[min(94vw,520px)] overflow-y-auto rounded-xl border border-os-line bg-os-surface p-5 shadow-2xl"
      >
        <h3 id={titleId} className="text-[16px] font-semibold text-os-ink">
          {title}
        </h3>
        <div className="mt-4 space-y-3">{children}</div>
        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">{footer}</div>
      </div>
    </div>,
    document.body,
  );
}
