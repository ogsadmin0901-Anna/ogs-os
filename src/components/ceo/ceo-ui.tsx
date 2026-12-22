import Link from "next/link";
import { ShieldOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { ceoTabHref, type CeoTab } from "@/lib/ceo/goal-business-model";
import { bizMessages, type BizLocale } from "@/lib/ceo/goal-business-i18n";
import { OsTabs } from "@/components/os/os-ui";

// Khung chung của Tổng quan CEO (OGS-36): breadcrumb riêng (giữ kỳ + bộ lọc trên link), tiêu đề + tab, màn "Không có quyền".

export interface Crumb {
  label: string;
  href?: string;
}

/** Breadcrumb riêng của khu CEO (breadcrumb chung theo đường dẫn không mang được kỳ / bộ lọc nên ẩn ở /ceo). */
export function CeoBreadcrumb({ items }: { items: Crumb[] }) {
  const t = useTranslations("components.ceo.ceoUi");
  return (
    <nav aria-label={t("breadcrumb")} className="mb-4 text-[12px]">
      <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        {items.map((c, i) => (
          <li key={`${i}-${c.label}`} className="flex min-w-0 items-center gap-1.5">
            {i > 0 && <span aria-hidden className="text-slate-300">/</span>}
            {c.href && i < items.length - 1 ? (
              <Link href={c.href} className="truncate text-slate-500 transition-colors hover:text-slate-800">
                {c.label}
              </Link>
            ) : (
              <span aria-current={i === items.length - 1 ? "page" : undefined} className="truncate font-medium text-slate-700">
                {c.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/**
 * Tiêu đề + thanh tab Điều hành (mặc định) | Mục tiêu kinh doanh (?tab=goals — OGS-78) | Tasks Performance (?tab=tasks — OGS-191),
 * theo khung OGS-71 (OsTabs).
 * Ngôn ngữ theo lựa chọn chung VI | EN của người dùng (OGS-73) — trang truyền `locale` (next-intl getLocale).
 */
export function CeoHeader({ subtitle, active = "ops", locale = "vi" }: { subtitle: string; active?: CeoTab; locale?: BizLocale }) {
  const t = bizMessages(locale);
  return (
    <div className="space-y-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t.header.title}</h1>
        <p className="mt-1 text-[13px] text-slate-500">{subtitle}</p>
      </div>
      <OsTabs
        ariaLabel={t.tabs.aria}
        active={active}
        className="mb-0 border border-os-line"
        tabs={[
          { key: "ops", label: t.tabs.ops, href: ceoTabHref("ops") },
          { key: "goals", label: t.tabs.goals, href: ceoTabHref("goals") },
          { key: "tasks", label: t.tabs.tasks, href: ceoTabHref("tasks") },
        ]}
      />
    </div>
  );
}

/** Không có quyền "Xem Tổng quan CEO" — không nạp / không hiện dữ liệu nào. */
export function CeoNoAccess() {
  const tlLibText = useTranslations("common.libText");
  const t = useTranslations("components.ceo.ceoUi");
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-slate-100">
        <ShieldOff size={26} className="text-slate-500" aria-hidden />
      </div>
      <h1 className="text-xl font-bold tracking-tight text-slate-900">{t("khongCoQuyenTruyCap")}</h1>
      <p className="mt-2 max-w-md text-[14px] text-slate-500">{t("nhoQuanTriVienGan", { CEO_DENIED: tlLibText("CEO_DENIED") })}</p>
      <Link href="/" className="mt-6 inline-flex h-10 items-center rounded-lg border border-slate-200 bg-white px-5 text-[13px] font-medium text-slate-700 hover:bg-slate-50">
        {t("veTrangChu")}
      </Link>
    </div>
  );
}

/** Kỳ sai trên URL → chỉ báo lỗi (thanh lọc cũng báo), không truy vấn. */
export function CeoFilterError({ message }: { message: string }) {
  const t = useTranslations("components.ceo.ceoUi");
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-6 text-center text-[13px] text-red-700">
      {t("chonLaiKyOThanh", { message })}
    </div>
  );
}
