import Link from "next/link";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { KpiCard, KpiGrid, SectionCard } from "@/components/os/os-ui";
import { BrandStepList } from "@/components/sales/brand/brand-steps";
import { MONEY_FLOW_STEPS, type BrandFlow } from "@/lib/crm/brand-page-model";
import type { BrandPageData, BrandProjectRef } from "@/lib/crm/brand-page-server";

// Tab Tổng quan của trang Nhãn hàng (OGS-211, Mockup V6.3): 4 ô số (Báo giá hiện tại · Bước hiện tại · Việc đang mở · Dự án), thẻ Thông tin
// nhãn và thẻ Luồng ra tiền 7 bước. Dữ liệu tính ở máy chủ (brand-page-server.ts loadBrandFlow / countOpenBrandTasks).

export function BrandOverview({
  data,
  flow,
  openTasks,
  projectCount,
  projects,
}: {
  data: BrandPageData;
  flow: BrandFlow;
  openTasks: number;
  /** Tổng số PRJ cấp từ Nhãn. */
  projectCount: number;
  /** Link PRJ người xem được xem (máy chủ đã lọc dự án Riêng tư). */
  projects: readonly BrandProjectRef[];
}) {
  const t = useTranslations("components.sales.brandPage");
  const tChannel = useTranslations("common.brandChannel");
  const { customer, brand } = data;
  const info: { label: string; value: ReactNode }[] = [
    { label: t("overview.khachHang"), value: customer.code ? `${customer.name} (${customer.code})` : customer.name },
    { label: t("overview.nganh"), value: brand.industry ?? "—" },
    { label: t("overview.kenh"), value: brand.channels.length ? brand.channels.map((c) => tChannel(c as never)).join(", ") : "—" },
    { label: t("overview.pic"), value: brand.pic ?? "—" },
    { label: t("overview.maNhan"), value: <span className="text-os-muted">{t("overview.khongCoMa")}</span> },
  ];
  const stateLabel = (done: boolean, current: boolean) => (done ? t("overview.daXong") : current ? t("overview.dangCho") : t("overview.chuaMo"));
  const steps = MONEY_FLOW_STEPS.map((key) => ({
    key,
    label: t(`step.${key}`),
    done: flow.done[key],
    current: flow.current === key,
    stateLabel: stateLabel(flow.done[key], flow.current === key),
  }));
  return (
    <div className="min-w-0" data-brand-overview>
      <KpiGrid cols={4} className="mb-[var(--os-block-gap)]">
        <KpiCard label={t("overview.baoGiaHienTai")} value={<span>{flow.latestVersion ? t("overview.banSo", { version: flow.latestVersion }) : "—"}</span>} />
        <KpiCard label={t("overview.buocHienTai")} value={<span className="block break-words text-[18px] leading-snug">{t(`stage.${flow.stage}`)}</span>} />
        <KpiCard label={t("overview.viecDangMo")} value={<span>{openTasks}</span>} hint={t("overview.viecDangMoGoiY")} />
        <KpiCard
          label={t("overview.duAn")}
          value={<span>{projectCount}</span>}
          hint={
            projects.length > 0 ? (
              <span className="flex flex-wrap gap-x-2">
                {projects.map((p) => (
                  <Link key={p.id} href={`/spaces/${p.spaceId}/projects/${p.id}`} className="font-medium text-os-ink hover:underline">
                    {p.code ?? p.name}
                  </Link>
                ))}
              </span>
            ) : (
              t("overview.duAnGoiY")
            )
          }
        />
      </KpiGrid>
      <div className="grid min-w-0 grid-cols-1 gap-x-[var(--os-block-gap)] lg:grid-cols-2">
        <SectionCard title={t("overview.thongTinNhan")}>
          <dl className="space-y-2 text-[13px]">
            {info.map((it) => (
              <div key={it.label} className="flex min-w-0 gap-3">
                <dt className="w-28 shrink-0 text-os-muted">{it.label}</dt>
                <dd className="min-w-0 break-words text-os-ink">{it.value}</dd>
              </div>
            ))}
          </dl>
        </SectionCard>
        <SectionCard title={t("overview.luongRaTien")}>
          <BrandStepList steps={steps} ariaLabel={t("overview.luongRaTien")} />
          <p className="mt-3 text-[12px] text-os-muted">{t("overview.moiBuocChiMo")}</p>
        </SectionCard>
      </div>
    </div>
  );
}
