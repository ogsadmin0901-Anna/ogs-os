"use client";

// OGS-449 (bổ sung Anna 02/01/2027 19:13) — ô "Vốn góp" dùng chung Tổng quan /finance và tab Ngân hàng → Tiền gửi & CCTG. Luật: capital-model.ts.
// Số lớn = vốn góp lũy kế tới ngày cuối kỳ; dòng phụ = phát sinh trong kỳ + số đợt. Bấm ô → hộp thoại danh sách các đợt (giao dịch NH
// "Góp vốn"), đợt trong kỳ đánh dấu. Chưa có đợt nào → "Chưa có đợt góp vốn".

import { useState } from "react";
import { useTranslations } from "next-intl";
import { BTN_GHOST, FinModal, useFinFmt } from "@/components/finance/finance-ui";
import { V4Table, type V4Column } from "@/components/finance/fin-v4-ui";
import type { CapitalSummary, CapitalTxn } from "@/lib/finance/capital-model";
import { cn } from "@/lib/utils";

export function CapitalCard({ summary, from, className }: { summary: CapitalSummary; /** Ngày đầu kỳ "YYYY-MM-DD". */ from: string; className?: string }) {
  const t = useTranslations("components.finance.capital");
  const f = useFinFmt();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        data-fin-capital
        className={cn(
          "min-w-0 rounded-xl border border-os-line bg-os-surface px-3 py-2.5 text-left transition-colors hover:border-os-accent hover:bg-white focus-visible:outline-2 focus-visible:outline-os-accent sm:px-4 sm:py-3",
          className,
        )}
      >
        <span className="block text-[11px] font-semibold text-slate-500 sm:text-[12px]">{t("label")}</span>
        <span className="mt-1 block break-words text-[17px] font-bold tabular-nums tracking-tight text-os-ink sm:text-[22px]">{f.vnd(summary.total)}</span>
        <span className="mt-0.5 block text-[11px] leading-snug text-slate-500 sm:text-[12px]">
          {t("hint", { date: f.ymd(summary.asOf), count: summary.count })}
          <span className="block">{t("inPeriod", { value: f.vnd(summary.inPeriod), count: summary.periodCount })}</span>
          <span className="mt-0.5 block font-semibold text-os-accent">{t("view")}</span>
        </span>
      </button>
      {open && <CapitalDialog summary={summary} from={from} onClose={() => setOpen(false)} />}
    </>
  );
}

function CapitalDialog({ summary, from, onClose }: { summary: CapitalSummary; from: string; onClose: () => void }) {
  const t = useTranslations("components.finance.capital");
  const f = useFinFmt();
  const columns: V4Column<CapitalTxn>[] = [
    { key: "code", header: t("col.code"), cell: (r) => <b className="font-semibold text-os-ink">{r.code}</b> },
    { key: "date", header: t("col.date"), cell: (r) => f.ymd(r.date) },
    { key: "amount", header: t("col.amount"), num: true, cell: (r) => f.vnd(r.amount) },
    { key: "counterparty", header: t("col.counterparty"), cell: (r) => r.counterparty ?? "—" },
    { key: "content", header: t("col.content"), cell: (r) => <span className="line-clamp-2 break-words">{r.content ?? "—"}</span> },
    {
      key: "period",
      header: t("col.period"),
      cell: (r) => (r.date >= from ? <span className="rounded-md bg-os-accent-soft px-2 py-0.5 text-[11px] font-semibold text-os-accent-ink">{t("inPeriodChip")}</span> : <span className="text-slate-400">—</span>),
    },
  ];
  return (
    <FinModal
      open
      title={t("dialogTitle", { date: f.ymd(summary.asOf) })}
      onClose={onClose}
      width={820}
      footer={
        <button type="button" onClick={onClose} className={BTN_GHOST}>
          {t("close")}
        </button>
      }
    >
      {summary.rows.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-slate-500">{t("empty")}</p>
      ) : (
        <>
          <div className="rounded-lg border border-os-line">
            <V4Table columns={columns} rows={summary.rows} rowKey={(r) => r.id} ariaLabel={t("label")} minWidth="min-w-[680px]" />
          </div>
          <p className="mt-2 text-right text-[12px] font-semibold tabular-nums text-os-ink">
            {t("total", { count: summary.count, value: f.vnd(summary.total) })}
          </p>
        </>
      )}
      <p className="mt-2 text-[11px] leading-relaxed text-slate-500">{t("note")}</p>
    </FinModal>
  );
}
