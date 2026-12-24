import { Construction } from "lucide-react";
import { CEO_TABS, ceoTabHref, type CeoTab } from "@/lib/ceo/goal-business-model";
import { bizMessages, type BizLocale } from "@/lib/ceo/goal-business-i18n";
import { OsTabs } from "@/components/os/os-ui";

// Khung chung của Tổng quan CEO (OGS-36 / OGS-188): dòng mô tả + tab, màn "Đang xây dựng".
// OGS-231: tiêu đề "Tổng quan CEO" và breadcrumb (Tổng quan CEO › tab › thẻ) do khung chung in (main-content / breadcrumb.tsx) — trang
// không in lại.

/**
 * Dòng mô tả theo tab + thanh 6 tab theo Mockup V6.3 (OGS-188): Mục tiêu kinh doanh (mặc định) · Điều hành · Client Overview · Tasks Performance ·
 * AI-Powered Management · Chấm công & OT — thanh gạch chân OsTabs (theme OGS-183), cuộn ngang khi hẹp. Tab đang mở giữ trên URL (?tab=).
 * Ngôn ngữ theo lựa chọn chung VI | EN của người dùng (OGS-73) — trang truyền `locale` (next-intl getLocale).
 */
export function CeoHeader({ subtitle, active, locale = "vi" }: { subtitle: string; active: CeoTab; locale?: BizLocale }) {
  const t = bizMessages(locale);
  return (
    <div className="space-y-3">
      <p data-page-subtitle className="min-w-0 text-[13px] text-slate-500">{subtitle}</p>
      <OsTabs
        ariaLabel={t.tabs.aria}
        active={active}
        className="mb-0"
        tabs={CEO_TABS.map((key) => ({ key, label: t.tabs[key], href: ceoTabHref(key) }))}
      />
    </div>
  );
}

/** Tab chưa làm (Chấm công & OT — V6.3 CEO 05): "Đang xây dựng". */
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
