import Link from "next/link";
import { Construction, ShieldOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { CEO_TABS, ceoTabHref, type CeoTab } from "@/lib/ceo/goal-business-model";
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
 * Tiêu đề + thanh 6 tab theo Mockup V6.3 (OGS-188): Mục tiêu kinh doanh (mặc định) · Điều hành · Client Overview · Tasks Performance ·
 * AI-Powered Management · Chấm công & OT — thanh gạch chân OsTabs (theme OGS-183), cuộn ngang khi hẹp. Tab đang mở giữ trên URL (?tab=).
 * Ngôn ngữ theo lựa chọn chung VI | EN của người dùng (OGS-73) — trang truyền `locale` (next-intl getLocale).
 */
export function CeoHeader({ subtitle, active, locale = "vi" }: { subtitle: string; active: CeoTab; locale?: BizLocale }) {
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
        className="mb-0"
        tabs={CEO_TABS.map((key) => ({ key, label: t.tabs[key], href: ceoTabHref(key) }))}
      />
    </div>
  );
}

/** Tab chưa làm (Client Overview, Tasks Performance, AI-Powered Management, Chấm công & OT — V6.3 CEO 02–05): "Đang xây dựng". */
export function CeoTabSoon({ locale = "vi" }: { locale?: BizLocale }) {
  const t = bizMessages(locale);
  return (
    <section data-screen-state="under-construction" className="flex min-h-[40vh] flex-col items-center justify-center rounded-xl border border-os-line bg-os-surface px-6 py-10 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-os-soft text-os-muted">
        <Construction size={26} aria-hidden />
      </div>
      <h2 className="text-[18px] font-semibold text-os-ink">{t.soon.title}</h2>
      <p className="mt-2 max-w-md text-[14px] text-os-muted">{t.soon.message}</p>
    </section>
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
