import { Construction } from "lucide-react";
import { useTranslations } from "next-intl";
import { CEO_TABS, ceoTabHref, type CeoTab } from "@/lib/ceo/goal-business-model";
import { bizMessages, type BizLocale } from "@/lib/ceo/goal-business-i18n";
import { OsTabs } from "@/components/os/os-ui";
import { CeoPeriodBar } from "@/components/ceo/ceo-period-bar";
import { CeoApprovalsBox, type CeoApprovalsData } from "@/components/ceo/ceo-approvals-box";

// Khung chung của CEO Command Center (OGS-36 → OGS-188 → OGS-337): dòng mô tả + 7 tab + bộ chọn kỳ chung + hộp "Chờ CEO duyệt" chung,
// màn "Đang làm". OGS-231: tiêu đề "Tổng quan CEO" và breadcrumb (Tổng quan CEO › tab › thẻ) do khung chung in (main-content /
// breadcrumb.tsx) — trang không in lại.

/** Phần dùng chung mọi tab (trang /ceo dựng 1 lần). */
export interface CeoShellData {
  /** Giá trị ?ky= của kỳ đang chọn (ceo-period-model.ts). */
  period: string;
  /** Hôm nay (giờ VN) — mốc YTD. */
  today: string;
  /** Tab đang mở có theo bộ chọn kỳ chung không (OGS-337: chỉ CEO Radar; tab khác chờ US riêng). */
  periodLinked: boolean;
  approvals: CeoApprovalsData;
  /** Mở sẵn hộp Chờ CEO duyệt (?approvals=open). */
  approvalsOpen: boolean;
}

/**
 * Dòng mô tả theo tab + thanh 7 tab (OGS-337, đúng thứ tự spec): Mục tiêu kinh doanh (mặc định) · CEO Radar · Dòng tiền & Công nợ ·
 * Danh mục khách hàng · Hiệu suất công việc · Nhân sự & Năng lực · Quản trị bằng AI — thanh gạch chân OsTabs, cuộn ngang khi hẹp. Tab
 * đang mở giữ trên URL (?tab=), link tab mang kỳ đang chọn (?ky=) để đổi tab vẫn giữ kỳ. Dưới thanh tab: bộ chọn kỳ + hộp Chờ CEO duyệt.
 * Ngôn ngữ theo lựa chọn chung VI | EN của người dùng (OGS-73) — trang truyền `locale`.
 */
export function CeoHeader({
  subtitle,
  active,
  locale = "vi",
  toolbar = true,
  shell,
}: {
  subtitle: string;
  active: CeoTab;
  locale?: BizLocale;
  /** false = tab tự đặt bộ chọn kỳ + hộp Chờ CEO duyệt (tab Dòng tiền & Công nợ theo mockup — OGS-361: kỳ ở đầu tab, hộp duyệt ở dưới). */
  toolbar?: boolean;
  shell: CeoShellData;
}) {
  const t = bizMessages(locale);
  return (
    <div className="space-y-3">
      <p data-page-subtitle className="min-w-0 text-[13px] text-slate-500">{subtitle}</p>
      <OsTabs
        ariaLabel={t.tabs.aria}
        active={active}
        className="mb-0"
        tabs={CEO_TABS.map((key) => ({ key, label: t.tabs[key], href: ceoTabHref(key, shell.period) }))}
      />
      {toolbar && (
        <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
          <CeoPeriodBar value={shell.period} today={shell.today} linked={shell.periodLinked} />
          <CeoApprovalsBox data={shell.approvals} defaultOpen={shell.approvalsOpen} />
        </div>
      )}
    </div>
  );
}

/** Tab chưa có nội dung (OGS-337 — chờ US riêng của tab): tên tab + "Tab này đang được làm". */
export function CeoTabSoon({ tab, locale = "vi" }: { tab: CeoTab; locale?: BizLocale }) {
  const t = bizMessages(locale);
  const tr = useTranslations("components.ceo.shell.soon");
  return (
    <section
      data-screen-state="under-construction"
      data-ceo-tab-soon={tab}
      className="flex min-h-[40vh] flex-col items-center justify-center rounded-xl border border-os-line bg-os-surface px-6 py-10 text-center"
    >
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-os-soft text-os-muted">
        <Construction size={26} aria-hidden />
      </div>
      <h2 className="text-[18px] font-semibold text-os-ink">{t.tabs[tab]}</h2>
      <p className="mt-2 max-w-md text-[14px] text-os-muted">{tr("message")}</p>
    </section>
  );
}
