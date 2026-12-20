"use client";

import { useEffect, useId, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { UserAvatar } from "@/components/ui/user-avatar";
import { type EmployeeStatusValue } from "@/lib/hr/hr-model";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Mảnh giao diện dùng chung của phân hệ Nhân sự (OGS-13).

/**
 * Thanh tab đầu trang: Nhân viên / Sơ đồ tổ chức (OGS-21) / Danh mục (chỉ hr.manage) / Phân quyền (OGS-87 — chỉ roles.view:
 * Admin, CEO, HR; trang /hr/roles tự kiểm lại ở máy chủ).
 */
export function HrNav({
  canManage,
  canViewRoles,
  canReassign = false,
}: {
  canManage: boolean;
  canViewRoles: boolean;
  /** users.reassign (CEO, People, Admin — OGS-168): tab "Hàng chờ phân công lại". */
  canReassign?: boolean;
}) {
  const t = useTranslations("components.hr.hrUi");
  const pathname = usePathname();
  const tabs = [
    { href: "/hr/employees", label: t("nhanVien") },
    { href: "/hr/org", label: t("soDoToChuc") },
    ...(canManage ? [{ href: "/hr/catalog", label: t("danhMuc") }] : []),
    ...(canViewRoles ? [{ href: "/hr/roles", label: t("phanQuyen") }] : []),
    // OGS-168: người quản lý tài khoản (CEO, People v63_ppl, Admin — cùng nhóm có users.reassign) đi tới trang Tài khoản (/users) từ
    // khu Nhân sự — menu V6.3 của People không có mục Users riêng.
    ...(canReassign ? [{ href: "/users", label: t("taiKhoan") }] : []),
    ...(canReassign ? [{ href: "/hr/reassign", label: t("hangChoPhanCongLai") }] : []),
  ];
  return (
    <nav className="flex gap-1 border-b border-slate-200" aria-label={t("nhanSu")}>
      {tabs.map((tab) => {
        const active = pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-[13px] font-medium transition-colors",
              active ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-800",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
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
