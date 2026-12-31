"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createPortal } from "react-dom";
import { FolderCog, Lock, X } from "lucide-react";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { ScrollTabsNav } from "@/components/os/scroll-tabs-nav";
import { UserAvatar } from "@/components/ui/user-avatar";
import { type EmployeeStatusValue } from "@/lib/hr/hr-model";
import { activeHrSub, activeHrTab, hrNavTabs, type HrNavAccess } from "@/lib/hr/people-nav-model";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Mảnh giao diện dùng chung của phân hệ Nhân sự (OGS-13).

/**
 * Thanh 8 tab People (OGS-416 — People Studio V1, mở rộng thanh 5 tab OGS-204): Tổng quan · Công việc · Nhân viên · Tổ chức (nút phụ
 * Danh mục) · Tài khoản & quyền (mục con Tài khoản / Phân quyền theo vai trò / Hàng chờ phân công lại) · Lương & phúc lợi · Chấm công &
 * OT · Working File. Tab ngoài quyền bị ẩn; riêng tab Lương thiếu hr.salary hiện dạng khoá (bấm → hiện dòng khoá, không mở link). Cờ
 * quyền do máy chủ tính (loadHrNavAccess); luật tab: src/lib/hr/people-nav-model.ts. Mỗi trang con tự kiểm lại quyền ở máy chủ.
 */
export function HrNav({ access }: { access: HrNavAccess }) {
  const t = useTranslations("components.hr.hrUi");
  const pathname = usePathname();
  const tabs = hrNavTabs(access);
  const activeKey = activeHrTab(tabs, pathname);
  const active = tabs.find((tab) => tab.key === activeKey) ?? null;
  const activeSub = active ? activeHrSub(active.subs, pathname) : null;
  const extraActive = active?.extra ? activeHrSub([active.extra], pathname) !== null : false;
  const [lockedOpen, setLockedOpen] = useState(false);
  const noteId = useId();
  return (
    <div className="min-w-0 space-y-2">
      <ScrollTabsNav ariaLabel={t("people")} activeKey={activeKey} className="flex gap-1 border-b border-slate-200">
        {tabs.map((tab) => {
          const on = tab.key === activeKey;
          if (tab.locked) {
            return (
              <button
                key={tab.key}
                type="button"
                aria-disabled="true"
                aria-expanded={lockedOpen}
                aria-controls={lockedOpen ? noteId : undefined}
                title={t("khoaLuong")}
                data-tab-locked={tab.key}
                onClick={() => setLockedOpen((v) => !v)}
                className="-mb-px inline-flex shrink-0 cursor-not-allowed items-center gap-1.5 whitespace-nowrap border-b-2 border-transparent px-3 py-2 text-[13px] font-medium text-slate-400"
              >
                <Lock className="size-3.5 shrink-0" aria-hidden />
                {t(`tab.${tab.key}`)}
                <span className="sr-only">{` (${t("khoaLuong")})`}</span>
              </button>
            );
          }
          return (
            <Link
              key={tab.key}
              href={tab.href}
              aria-current={on ? "page" : undefined}
              className={cn(
                "-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-[13px] font-medium transition-colors",
                on ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-800",
              )}
            >
              {t(`tab.${tab.key}`)}
            </Link>
          );
        })}
      </ScrollTabsNav>
      {lockedOpen && (
        <p
          id={noteId}
          role="status"
          data-hr-locked-note
          className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[12px] text-slate-600"
        >
          <Lock className="size-3.5 shrink-0 text-slate-400" aria-hidden />
          <span>
            <span className="font-medium text-slate-700">{t("tab.salary")}</span> · {t("khoaLuong")}
          </span>
        </p>
      )}
      {active && (active.subs.length > 1 || active.extra) && (
        <div className="flex items-center gap-1.5">
          {active.subs.length > 1 && (
            <ScrollTabsNav ariaLabel={t(`tab.${active.key}`)} activeKey={activeSub} className="flex flex-1 gap-1">
              {active.subs.map((sub) => {
                const on = sub.key === activeSub;
                return (
                  <Link
                    key={sub.key}
                    href={sub.href}
                    aria-current={on ? "page" : undefined}
                    className={cn(
                      "shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors",
                      on ? "bg-blue-50 text-blue-700" : "text-slate-500 hover:bg-slate-100 hover:text-slate-800",
                    )}
                  >
                    {t(`sub.${sub.key}`)}
                  </Link>
                );
              })}
            </ScrollTabsNav>
          )}
          {active.extra && (
            <Link
              href={active.extra.href}
              aria-current={extraActive ? "page" : undefined}
              className={cn(
                "ml-auto inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-[12px] font-medium transition-colors",
                extraActive ? "border-blue-200 bg-blue-50 text-blue-700" : "border-slate-200 text-slate-600 hover:bg-slate-50",
              )}
            >
              <FolderCog className="size-3.5" aria-hidden /> {t("sub.catalog")}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

const STATUS_CLASS: Record<EmployeeStatusValue, string> = {
  PROBATION: "bg-amber-50 text-amber-700 ring-amber-200",
  ACTIVE: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  RESIGNED: "bg-slate-100 text-slate-500 ring-slate-200",
};

export function StatusBadge({ status }: { status: EmployeeStatusValue }) {
  const tlEmployeeStatus = useTranslations("common.employeeStatus");
  return (
    <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset", STATUS_CLASS[status])}>
      {tlEmployeeStatus(status)}
    </span>
  );
}

export function EmployeeAvatar({ name, avatarUrl, size = "md" }: { name: string; avatarUrl: string | null; size?: "sm" | "md" | "lg" }) {
  const cls = {
    sm: "h-6 w-6 text-[10px]",
    md: "h-8 w-8 text-[11px]",
    lg: "h-16 w-16 text-[20px]",
  }[size];
  return (
    <UserAvatar
      name={name}
      avatarUrl={avatarUrl}
      className={cn("rounded-full bg-gradient-to-br from-blue-500 to-blue-700 font-bold text-white", cls)}
    />
  );
}

/** Ô nhập có nhãn + lỗi ngay dưới ô. */
export function Field({
  label,
  required,
  error,
  hint,
  htmlFor,
  children,
  className,
}: {
  label: string;
  required?: boolean;
  error?: string | null;
  hint?: string;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="block text-[12px] font-medium text-slate-600">
        {label}
        {required && <span className="text-red-500"> *</span>}
      </label>
      {children}
      {error ? (
        <p className="text-[12px] text-red-600" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[11px] text-slate-400">{hint}</p>
      ) : null}
    </div>
  );
}

export const inputClass =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50 disabled:text-slate-400 aria-[invalid=true]:border-red-400";

/** Hộp thoại portal ra document.body (Esc / bấm nền để đóng, khoá khi đang lưu). */
export function HrModal({
  open,
  title,
  onClose,
  busy,
  children,
  footer,
  width = 480,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  busy?: boolean;
  children: ReactNode;
  footer: ReactNode;
  width?: number;
}) {
  const t = useTranslations("components.hr.hrUi");
  const titleId = useId();
  const panelRef = useFocusTrap<HTMLDivElement>({ active: open });
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy && !e.defaultPrevented) onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open, busy, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={busy ? undefined : onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative flex max-h-[90vh] w-full flex-col rounded-xl border border-slate-200 bg-white shadow-2xl"
        style={{ maxWidth: width }}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <h3 id={titleId} className="text-[15px] font-semibold text-slate-900">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label={t("dong")}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-40"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3">{footer}</div>
      </div>
    </div>,
    document.body,
  );
}
