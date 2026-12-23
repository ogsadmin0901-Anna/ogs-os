"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { ScreenEmpty } from "@/components/screen-state";
import { KpiCard, KpiGrid, OsTable, SectionCard, StatusChip, type OsColumn, type StatusTone } from "@/components/os/os-ui";
import { useFinFmt } from "@/components/finance/finance-ui";
import type { AgingRow, AgingView, DueTone, LineStatus, MatRow } from "@/lib/finance/finance-formulas";
import type { ArApView, ReconciliationView } from "@/lib/finance/finance-queries";
import { cn } from "@/lib/utils";

// 2 tab của /finance V6.3 (OGS-202, màn W09) — chỉ để xem, máy chủ đã kiểm quyền riêng finance.recon.view và lọc theo bộ lọc chung.
//  - Bank Reconciliation: bảng MAT 6 cột đúng thứ tự Match_ID · Bank_Txn_ID · Doc Type · Doc_ID · Amount matched · Line Status; Line Status
//    lọc ở ô Status của thanh lọc chung (mặc định Tất cả). Dòng Chưa khớp: nhãn đỏ.
//  - AR & AP Tracker: 2 phần Phải thu / Phải trả, mỗi phần 4 khoảng (tổng tiền + số khoản) + danh sách khoản. Màu: đỏ = quá hạn hoặc đến hạn
//    hôm nay, cam = còn 1–7 ngày (finance-formulas.ts dueToneOf).
// Tiền đủ chữ số, canh phải. Trống → "Chưa có dữ liệu" theo bộ lọc; đang tải / lỗi: khung /finance (finance-frame.tsx, page.tsx).

const LINE_TONE: Record<LineStatus, StatusTone> = { UNMATCHED: "red", PARTIAL: "yellow", MATCHED: "green" };

function Money({ value, className }: { value: number; className?: string }) {
  const f = useFinFmt();
  return <span className={cn("tabular-nums", className)}>{f.vnd(value)}</span>;
}

// ---------- Bank Reconciliation ----------

export function ReconciliationTab({ view, canManage }: { view: ReconciliationView; canManage: boolean }) {
  const t = useTranslations("components.finance.recon");
  const tTabs = useTranslations("components.finance.financeTabs");
  if (view.rows.length === 0) return <ScreenEmpty title={tTabs("chuaCoDuLieu")} hint={tTabs("khongCoBanGhiTheoBoLoc")} />;
  const docHref = (r: MatRow): string | null => {
    if (!r.docRecordId) return null;
    if (r.docType === "INVOICE") return `/finance/invoices/${r.docRecordId}`;
    return canManage ? `/finance?tab=expense&sub=expenses&edit=${r.docRecordId}` : null;
  };
  const columns: OsColumn<MatRow>[] = [
    { key: "match", header: t("cot.matchId"), mobile: "title", cell: (r) => <span className="break-all font-mono text-[11px] text-os-ink">{r.matchId ?? "—"}</span> },
    { key: "bank", header: t("cot.bankTxnId"), cell: (r) => <span className="font-semibold text-os-ink">{r.bankCode}</span> },
    { key: "docType", header: t("cot.docType"), cell: (r) => (r.docType ? t(`docType.${r.docType}`) : "—") },
    {
      key: "docId",
      header: t("cot.docId"),
      cell: (r) => {
        const href = docHref(r);
        if (!r.docId) return "—";
        return href ? (
          <Link href={href} className="hover:underline">
            {r.docId}
          </Link>
        ) : (
          r.docId
        );
      },
      mobileCell: (r) => r.docId ?? "—",
    },
    { key: "amount", header: t("cot.amountMatched"), className: "text-right", cell: (r) => (r.amount === null ? "—" : <Money value={r.amount} />), sortValue: (r) => r.amount ?? -1 },
    { key: "status", header: t("cot.lineStatus"), mobile: "status", cell: (r) => <StatusChip label={t(`lineStatus.${r.lineStatus}`)} tone={LINE_TONE[r.lineStatus]} /> },
  ];
  return (
    <SectionCard title={t("tieuDe")} subtitle={t("dong", { count: view.rows.length, banks: view.bankCount })}>
      <p className="mb-2 text-[12px] text-os-muted">{t("chiDeXem")}</p>
      {view.truncated && (
        <p role="status" className="mb-2 rounded-md bg-amber-50 px-3 py-2 text-[12px] font-medium text-amber-800">
          {t("biCat")}
        </p>
      )}
      <OsTable columns={columns} rows={view.rows} rowKey={(r) => r.key} mobileOpenLabel={t("mo")} />
    </SectionCard>
  );
}

// ---------- AR & AP Tracker ----------

const TONE_TEXT: Record<Exclude<DueTone, null>, string> = { red: "text-os-danger", orange: "text-orange-700" };

/** Nhãn cảnh báo của 1 khoản: đỏ (quá hạn N ngày / đến hạn hôm nay), cam (còn N ngày), không tô → "—". */
function AlertChip({ row }: { row: AgingRow }) {
  const t = useTranslations("components.finance.arap");
  if (row.tone === "red") {
    return <StatusChip label={row.daysOverdue > 0 ? t("canhBao.quaHan", { days: row.daysOverdue }) : t("canhBao.homNay")} tone="red" />;
  }
  if (row.tone === "orange") {
    const label = t("canhBao.conNgay", { days: row.daysLeft ?? 0 });
    return (
      <span title={label} className="inline-flex max-w-full items-center truncate rounded-md border border-orange-200 bg-os-surface px-2 py-0.5 text-[11px] font-medium text-orange-700">
        {label}
      </span>
    );
  }
  return <span className="text-os-muted">—</span>;
}

function AgingSection({
  title,
  hint,
  labelHeader,
  view,
  hrefOf,
}: {
  title: string;
  hint: string;
  labelHeader: string;
  view: AgingView;
  hrefOf: (row: AgingRow) => string | null;
}) {
  const t = useTranslations("components.finance.arap");
  const f = useFinFmt();
  const columns: OsColumn<AgingRow>[] = [
    {
      key: "code",
      header: t("cot.ma"),
      mobile: "title",
      cell: (r) => {
        const href = hrefOf(r);
        return href ? (
          <Link href={href} className="font-semibold text-os-ink hover:underline">
            {r.code}
          </Link>
        ) : (
          <span className="font-semibold text-os-ink">{r.code}</span>
        );
      },
      mobileCell: (r) => r.code,
    },
    { key: "label", header: labelHeader, cell: (r) => <span className="line-clamp-2">{r.label ?? "—"}</span> },
    {
      key: "due",
      header: t("cot.han"),
      cell: (r) => <span className={cn(r.tone && cn("font-semibold", TONE_TEXT[r.tone]))}>{r.dueDate ? f.ymd(r.dueDate) : t("khongHan")}</span>,
      sortValue: (r) => r.dueDate ?? "9999-99-99",
    },
    { key: "bucket", header: t("cot.khoang"), cell: (r) => t(`bucket.${r.bucket}`) },
    { key: "overdue", header: t("cot.soNgayQuaHan"), className: "text-right", cell: (r) => <span className="tabular-nums">{r.daysOverdue}</span>, sortValue: (r) => r.daysOverdue },
    {
      key: "outstanding",
      header: t("cot.conNo"),
      className: "text-right",
      cell: (r) => <Money value={r.outstanding} className={cn(r.tone && cn("font-semibold", TONE_TEXT[r.tone]))} />,
      sortValue: (r) => r.outstanding,
    },
    { key: "alert", header: t("cot.canhBao"), mobile: "status", cell: (r) => <AlertChip row={r} /> },
  ];
  return (
    <SectionCard title={title} subtitle={hint} action={<span className="text-[13px] font-semibold text-os-ink">{t("tong", { value: f.vnd(view.total) })}</span>}>
      <KpiGrid cols={4} className="mb-3">
        {view.buckets.map((b) => (
          <KpiCard
            key={b.key}
            label={t(`bucket.${b.key}`)}
            value={<Money value={b.total} />}
            hint={t("soKhoan", { count: b.count })}
            danger={b.key !== "NOT_DUE" && b.total > 0}
          />
        ))}
      </KpiGrid>
      <OsTable
        columns={columns}
        rows={view.rows}
        rowKey={(r) => r.id}
        mobileOpenLabel={t("mo")}
        empty={<p className="py-6 text-center text-[13px] text-slate-600">{t("khongCoKhoan")}</p>}
      />
    </SectionCard>
  );
}

export function ArApTab({ view, canManage }: { view: ArApView; canManage: boolean }) {
  const t = useTranslations("components.finance.arap");
  const f = useFinFmt();
  return (
    <div className="min-w-0 space-y-[var(--os-block-gap)]">
      <p className="text-[12px] text-os-muted">{t("tinhToiNgay", { date: f.ymd(view.asOf) })}</p>
      <AgingSection title={t("ar")} hint={t("arGoiY")} labelHeader={t("cot.hopDong")} view={view.ar} hrefOf={(r) => `/finance/invoices/${r.id}`} />
      <AgingSection
        title={t("ap")}
        hint={t("apGoiY")}
        labelHeader={t("cot.nhaCungCapNoiDung")}
        view={view.ap}
        hrefOf={(r) => (canManage ? `/finance?tab=expense&sub=expenses&edit=${r.id}` : null)}
      />
    </div>
  );
}
