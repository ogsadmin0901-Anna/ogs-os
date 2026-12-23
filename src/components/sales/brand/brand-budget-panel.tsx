"use client";

import { LoaderCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { KpiCard, KpiGrid, OS_ACTION_CLASS, OsTable, SectionCard, StatusChip, type OsColumn, type StatusTone } from "@/components/os/os-ui";
import { ScreenEmpty } from "@/components/screen-state";
import { useFinanceAction } from "@/components/finance/finance-ui";
import { BrandLockLine } from "@/components/sales/brand/brand-steps";
import { ceoApproveBrandBudget, ceoApproveBrandPlan } from "@/actions/crm-brand-page";
import { formatVnd } from "@/lib/budgets/budget-model";
import type { BudgetStatusValue } from "@/lib/budgets/budget-model";
import type { BudgetSheetRow } from "@/lib/crm/brand-page-model";
import type { BrandBudgetView } from "@/lib/budgets/budget-server";

// Tab "Kế hoạch & ngân sách" của trang Nhãn (OGS-211, Mockup V6.3): thẻ "Cửa 2 · Kế hoạch, ngân sách và yêu cầu chi" — bảng Hồ sơ · Kỳ ·
// Số tiền · Trạng thái, 4 ô Hạn mức · Đã dùng · Đã cam kết · Còn được dùng (kỳ mới nhất), nút "CEO duyệt kế hoạch" / "CEO duyệt ngân
// sách" (chỉ CEO; người khác thấy "Manager trình, CEO duyệt cuối."), dòng khoá việc thuộc kế hoạch (giả định G1).
// OGS-170: người không có quyền tiền nhận dữ liệu KHÔNG có số (máy chủ cắt — brandBudgetSheet) → không có cột Số tiền, không có 4 ô.

const TONE: Record<BudgetStatusValue, StatusTone> = { DRAFT: "gray", SUBMITTED: "yellow", APPROVED: "green" };

export function BrandBudgetPanel({ view }: { view: BrandBudgetView }) {
  const t = useTranslations("components.sales.brandPage.budget");
  const { run, busy } = useFinanceAction();
  const seeMoney = view.totals !== undefined;
  const planApproved = new Set(view.rows.filter((r) => r.kind === "plan" && r.status === "APPROVED").map((r) => r.period));

  const approveButton = (r: BudgetSheetRow) => {
    if (!view.canApprove || r.status === "APPROVED") return null;
    // Ngân sách chỉ duyệt được sau khi kế hoạch cùng kỳ đã được CEO duyệt (máy chủ chặn lại — 422).
    if (r.kind === "budget" && !planApproved.has(r.period)) return null;
    const label = r.kind === "plan" ? t("nutDuyetKeHoach") : t("nutDuyetNganSach");
    return (
      <button
        type="button"
        className={OS_ACTION_CLASS}
        disabled={busy}
        onClick={() => void run(() => (r.kind === "plan" ? ceoApproveBrandPlan(r.id) : ceoApproveBrandBudget(r.id)), t("daDuyet"))}
      >
        {busy && <LoaderCircle size={12} className="animate-spin" aria-hidden />}
        {label}
      </button>
    );
  };

  const columns: OsColumn<BudgetSheetRow>[] = [
    {
      key: "doc",
      header: t("hoSo"),
      mobile: "title",
      cell: (r) => (
        <span className="line-clamp-2 min-w-0 break-words">
          {r.kind === "plan" ? t("keHoach") : r.project ? t("nganSachDuAn", { project: r.project.code ?? r.project.name }) : t("nganSach")}
        </span>
      ),
    },
    { key: "period", header: t("ky"), cell: (r) => r.period },
    ...(seeMoney ? [{ key: "amount", header: t("soTien"), className: "text-right tabular-nums", cell: (r: BudgetSheetRow) => (r.amount !== undefined ? formatVnd(r.amount) : "—") }] : []),
    { key: "status", header: t("trangThai"), mobile: "status", cell: (r) => <StatusChip label={t(`status.${r.status}`)} tone={TONE[r.status]} /> },
    ...(view.canApprove ? [{ key: "act", header: t("thaoTac"), cell: (r: BudgetSheetRow) => approveButton(r) ?? "—" }] : []),
  ];

  return (
    <div className="min-w-0" data-brand-budget>
      {view.totals && (
        <KpiGrid cols={4} className="mb-[var(--os-block-gap)]">
          <KpiCard label={t("hanMuc")} value={formatVnd(view.totals.limit)} hint={view.period ? t("kyMoiNhat", { period: view.period }) : undefined} />
          <KpiCard label={t("daDung")} value={formatVnd(view.totals.used)} />
          <KpiCard label={t("daCamKet")} value={formatVnd(view.totals.committed)} />
          <KpiCard label={t("conDuocDung")} value={formatVnd(view.totals.remaining)} danger={view.totals.remaining < 0} />
        </KpiGrid>
      )}
      <SectionCard title={t("cua2")} subtitle={view.canApprove ? undefined : t("managerTrinh")}>
        {view.rows.length === 0 ? (
          <ScreenEmpty title={t("chuaCoKeHoach")} hint={t("chuaCoKeHoachGoiY")} />
        ) : (
          <OsTable columns={columns} rows={view.rows} rowKey={(r) => r.key} />
        )}
        <div className="mt-3">
          {view.unlocked && view.period ? (
            <p className="text-[12px] text-os-accent-ink">{t("daMo", { period: view.period })}</p>
          ) : (
            <BrandLockLine tone="warning">{t("khoa")}</BrandLockLine>
          )}
        </div>
      </SectionCard>
    </div>
  );
}
