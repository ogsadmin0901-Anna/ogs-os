"use client";

import { useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon, type IconName } from "@/components/sales/customer/customer-icons";
import { BTN_OUTLINE, CARD, FOCUS_RING } from "@/components/sales/customer/customer-styles";
import { useTranslations } from "next-intl";

// 5 trạng thái màn hình của hồ sơ khách (OGS-58): Đang tải (khung xương — customer-skeletons.tsx), Chưa có dữ liệu,
// Không có kết quả (đang lọc), Lỗi (Thử lại = tải lại dữ liệu server), Không có quyền.

function StateBox({ icon, tone, title, children, compact }: { icon: IconName; tone: string; title: string; children?: ReactNode; compact?: boolean }) {
  return (
    <div className={`${compact ? "" : CARD} flex flex-col items-center gap-2 px-6 ${compact ? "py-5" : "py-10"} text-center`}>
      <span className={`flex h-10 w-10 items-center justify-center rounded-full ${tone}`}>
        <Icon name={icon} size={18} />
      </span>
      <p className="text-[13px] font-semibold text-slate-800">{title}</p>
      {children}
    </div>
  );
}

/** Chưa có dữ liệu — kèm tên mục. */
export function TabEmpty({ label, hint, icon = "note", compact }: { label: string; hint?: string; icon?: IconName; compact?: boolean }) {
  const t = useTranslations("components.sales.customer.customerTabStates");
  return (
    <StateBox icon={icon} tone="bg-slate-100 text-slate-500" title={t("chuaCoDuLieu")} compact={compact}>
      <p className="text-[12px] text-slate-600">{label}</p>
      {hint && <p className="text-[12px] text-slate-500">{hint}</p>}
    </StateBox>
  );
}

/** Xoá lọc: link (bộ lọc đọc ở server) hoặc hàm (bộ lọc giữ ở trình duyệt — useUrlState). */
type Clear = { clearHref: string; onClear?: never } | { onClear: () => void; clearHref?: never };

function ClearControl({ clear, className, children, ...aria }: { clear: Clear; className: string; children: ReactNode; "aria-label"?: string; title?: string }) {
  if (clear.onClear) {
    return (
      <button type="button" onClick={clear.onClear} className={className} {...aria}>
        {children}
      </button>
    );
  }
  return (
    <Link href={clear.clearHref} scroll={false} className={className} {...aria}>
      {children}
    </Link>
  );
}

/** Đang lọc mà không có dòng nào — nút Xoá lọc về danh sách đầy đủ. */
export function TabNoResults({ compact, ...clear }: Clear & { compact?: boolean }) {
  const t = useTranslations("components.sales.customer.customerTabStates");
  return (
    <StateBox icon="history" tone="bg-amber-50 text-amber-600" title={t("khongCoKetQuaPhu")} compact={compact}>
      <ClearControl clear={clear} className={`${BTN_OUTLINE} mt-1`}>
        {t("xoaLoc")}
      </ClearControl>
    </StateBox>
  );
}

/** Không tải được — Thử lại = chạy lại phần server của trang (chỉ khối lỗi đổi). */
export function TabError({ compact }: { compact?: boolean }) {
  const t = useTranslations("components.sales.customer.customerTabStates");
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <div role="alert">
      <StateBox icon="cancel" tone="bg-red-50 text-red-600" title={t("khongTaiDuocDuLieu")} compact={compact}>
        <button type="button" disabled={pending} onClick={() => start(() => router.refresh())} className={`${BTN_OUTLINE} mt-1`}>
          {pending ? t("dangThuLai") : t("thuLai")}
        </button>
      </StateBox>
    </div>
  );
}

/** Không có quyền — không lộ tên / nội dung mục. */
export function TabForbidden() {
  const t = useTranslations("components.sales.customer.customerTabStates");
  return (
    <StateBox icon="user" tone="bg-slate-100 text-slate-500" title={t("banKhongCoQuyenXem")}>
      <p className="text-[12px] text-slate-500">{t("lienHeQuanTriSpace")}</p>
    </StateBox>
  );
}

/** Chip bộ lọc đang áp + nút Xoá lọc. */
export function ActiveFilterChip({ label, ...clear }: Clear & { label: string }) {
  const t = useTranslations("components.sales.customer.customerTabStates");
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="inline-flex h-7 items-center gap-1 rounded-full border border-blue-200 bg-blue-50 pl-3 pr-1 text-[12px] font-semibold text-blue-700">
        {label}
        <ClearControl clear={clear} aria-label={t("boLoc", { label })} title={t("boLoc2")} className={`inline-flex h-5 w-5 items-center justify-center rounded-full hover:bg-blue-100 ${FOCUS_RING}`}>
          <Icon name="cancel" size={12} strokeWidth={2.2} />
        </ClearControl>
      </span>
      <ClearControl clear={clear} className={`rounded text-[12px] font-semibold text-slate-600 hover:text-blue-700 hover:underline ${FOCUS_RING}`}>
        {t("xoaLoc")}
      </ClearControl>
    </span>
  );
}
