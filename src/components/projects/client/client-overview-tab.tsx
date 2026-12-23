"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { KpiCard, KpiGrid, StatusChip } from "@/components/os/os-ui";
import { GoalModal } from "@/components/goals/goal-modal";
import { CustomerFinanceTab } from "@/components/finance/customer-finance-tab";
import { useAppLocale } from "@/components/i18n/use-format";
import { formatVnd } from "@/lib/finance/finance-format";
import { formatRange } from "@/lib/projects/format";
import { customerHref } from "@/lib/search/global-search-model";
import { brandPageHref } from "@/lib/crm/brand-page-model";
import type { AcceptanceEntry } from "@/lib/projects/client-project-model";
import type { ClientOverviewData, ClientProjectHead, ProjectLinkRef } from "@/lib/projects/client-project-server";
import { projectHref } from "../project-ui";
import { useProjectStatusLabel } from "./client-ui";

// OGS-212 — tab Tổng quan của dự án khách (W26): ô số Giá trị HĐ · Status HĐ · Số ngày chạy; CEO / Finance thêm Đã thu · Còn phải thu (bấm mở
// Chi tiết số liệu = hợp đồng / hóa đơn của PRJ). Bảng thông tin: Khách hàng · Nhãn hàng · Phụ lục · Kỳ · PIC · Biên bản nghiệm thu (+ Ngân sách
// với CEO / Finance). Người không có quyền xem tiền nhận dữ liệu đã bỏ các khoá tiền ở máy chủ → không có ô / dòng đó.

const LINK = "font-medium text-os-ink underline-offset-2 hover:text-blue-700 hover:underline";

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 grid-cols-1 gap-0.5 px-4 py-2.5 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-3">
      <dt className="text-[12px] font-medium text-os-muted sm:text-[13px]">{label}</dt>
      <dd className="min-w-0 break-words text-[13px] text-os-ink">{children}</dd>
    </div>
  );
}

function ProjectLink({ project }: { project: ProjectLinkRef }) {
  return (
    <Link href={projectHref(project.spaceId, project.id)} className={LINK}>
      {project.projectCode ? `${project.projectCode} · ${project.name}` : project.name}
    </Link>
  );
}

function useAcceptanceLabel() {
  const t = useTranslations("components.projects.clientProject.overview");
  const thisYear = new Date().getFullYear();
  return (e: AcceptanceEntry) => {
    const month = e.year === thisYear ? t("thang", { month: e.month }) : t("thangNam", { month: e.month, year: e.year });
    return e.state === "signed" ? t("daKy", { month }) : t("choKy", { month });
  };
}

export function ClientOverviewTab({ detail, head, data }: { detail: { name: string; projectCode: string | null }; head: ClientProjectHead; data: ClientOverviewData }) {
  const t = useTranslations("components.projects.clientProject.overview");
  const locale = useAppLocale();
  const statusLabel = useProjectStatusLabel();
  const acceptanceLabel = useAcceptanceLabel();
  const [detailOpen, setDetailOpen] = useState(false);
  const range = formatRange(head.startDate, head.endDate, locale);
  const money = (n: number) => `${formatVnd(n, locale)} ₫`;
  const canOpenDetail = !!data.finance;

  const moneyCard = (label: string, value: number, danger?: boolean) =>
    canOpenDetail ? (
      <button
        type="button"
        onClick={() => setDetailOpen(true)}
        aria-haspopup="dialog"
        title={t("moChiTiet")}
        className="block w-full min-w-0 rounded-xl text-left transition-shadow hover:shadow-[var(--os-shadow-pop)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
      >
        <KpiCard label={label} value={money(value)} danger={danger} hint={t("moChiTiet")} />
      </button>
    ) : (
      <KpiCard label={label} value={money(value)} danger={danger} />
    );

  return (
    <div className="space-y-4" data-client-overview>
      <KpiGrid cols={3}>
        <KpiCard label={t("giaTriHd")} value={money(data.contractValue)} hint={t("giaTriHdHint")} />
        <KpiCard label={t("statusHd")} value={<StatusChip label={statusLabel(head.contractStatus)} />} />
        <KpiCard
          label={t("soNgayChay")}
          value={data.daysRunning === null ? "—" : t("soNgay", { count: data.daysRunning })}
          hint={data.daysRunning === null ? t("chuaCoNgayBatDau") : undefined}
        />
      </KpiGrid>
      {data.received !== undefined && data.outstanding !== undefined && (
        <KpiGrid cols={2}>
          {moneyCard(t("daThu"), data.received)}
          {moneyCard(t("conPhaiThu"), data.outstanding, data.outstanding > 0)}
        </KpiGrid>
      )}

      <section aria-label={t("thongTin")} className="overflow-hidden rounded-xl border border-os-line bg-os-surface">
        <h3 className="border-b border-os-line px-4 py-3 text-[14px] font-semibold text-os-ink">{t("thongTin")}</h3>
        <dl className="divide-y divide-os-line">
          <InfoRow label={t("khachHang")}>
            {head.customer ? (
              <Link href={customerHref(head.customer.spaceId, head.customer.id)} className={LINK}>
                {head.customer.name}
              </Link>
            ) : (
              t("chuaGan")
            )}
          </InfoRow>
          <InfoRow label={t("nhanHang")}>
            {head.brand && head.customer ? (
              <Link href={brandPageHref(head.customer.spaceId, head.customer.id, head.brand.id)} className={LINK}>
                {head.brand.name}
              </Link>
            ) : (
              t("chuaGan")
            )}
          </InfoRow>
          <InfoRow label={t("phuLuc")}>
            {head.annex ? head.annex.number : head.contract ? t("hopDong", { code: head.contract.code, title: head.contract.title }) : "—"}
          </InfoRow>
          <InfoRow label={t("ky")}>{range ?? t("chuaCoKy")}</InfoRow>
          <InfoRow label={t("pic")}>{head.owner?.name ?? t("chuaGan")}</InfoRow>
          <InfoRow label={t("bienBanNghiemThu")}>
            {data.acceptance.length === 0 ? t("chuaCoMoc") : data.acceptance.map(acceptanceLabel).join(" · ")}
          </InfoRow>
          {head.canSeeMoney && (
            <InfoRow label={t("nganSach")}>{head.approvedBudget === null ? t("chuaCoNganSach") : money(head.approvedBudget)}</InfoRow>
          )}
          {head.predecessor && (
            <InfoRow label={t("prjTienNhiem")}>
              <ProjectLink project={head.predecessor} />
            </InfoRow>
          )}
          {head.successor && (
            <InfoRow label={t("prjKeNhiem")}>
              <ProjectLink project={head.successor} />
            </InfoRow>
          )}
        </dl>
      </section>

      {data.finance && (
        <GoalModal
          open={detailOpen}
          title={t("chiTietSoLieu")}
          subtitle={t("chiTietSoLieuSub", { project: detail.projectCode ?? detail.name })}
          onClose={() => setDetailOpen(false)}
          width="max-w-3xl"
        >
          <CustomerFinanceTab data={data.finance} />
        </GoalModal>
      )}
    </div>
  );
}
