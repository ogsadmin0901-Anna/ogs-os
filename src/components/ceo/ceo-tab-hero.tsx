import { useTranslations } from "next-intl";
import { bizMessages, type BizLocale } from "@/lib/ceo/goal-business-i18n";
import type { CeoTab } from "@/lib/ceo/goal-business-model";
import { CeoPeriodBar } from "@/components/ceo/ceo-period-bar";
import { CeoRefreshButton } from "@/components/ceo/ceo-refresh-button";

// Phần đầu DÙNG CHUNG của cả 7 tab Tổng quan CEO (OGS-380 — tách từ phần đầu tab Dòng tiền & Công nợ OGS-361, tab chuẩn). Vẽ ngay dưới
// thanh tab, NGOÀI Suspense và ngoài khung CSS riêng của từng tab (khung nền xanh nhạt của tab 1, 2, 5, 6, 7) để cỡ chữ, khoảng
// cách, màu giống hệt nhau ở mọi tab. Trái: dòng nhỏ «TỔNG QUAN CEO · <tên tab>» (tên tab = chữ trên thanh tab), tiêu đề, dòng phụ.
// Phải: bộ chọn kỳ chung («Kỳ báo cáo» + ô chọn + dòng ngày, tự xuống dòng khi chật) + nút Làm mới. Màn hẹp: cụm kỳ xuống dưới khối
// tiêu đề (flex-wrap).

export function CeoTabHero({
  tab,
  locale,
  title,
  desc,
  period,
  today,
}: {
  tab: CeoTab;
  locale: BizLocale;
  title: string;
  desc: string;
  /** Giá trị ?ky= của kỳ đang chọn. */
  period: string;
  today: string;
}) {
  const t = useTranslations("components.ceo.tabHero");
  return (
    <section className="flex flex-wrap items-end justify-between gap-4 text-[#172b25]" data-ceo-tab-hero={tab}>
      <div className="min-w-0">
        <span className="text-[13px] font-[750] uppercase tracking-[1.2px] text-[#3b795e]">{t("eyebrow", { tab: bizMessages(locale).tabs[tab] })}</span>
        <h2 className="mt-1 text-[clamp(26px,4vw,39px)] font-semibold leading-[1.1] tracking-[-1.4px]">{title}</h2>
        <p className="mt-1.5 text-[15px] text-[#667a70]">{desc}</p>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <CeoPeriodBar value={period} today={today} linked label={t("kyBaoCao")} />
        <CeoRefreshButton />
      </div>
    </section>
  );
}
