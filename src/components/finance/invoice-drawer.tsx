"use client";

// OGS-402 — drawer chi tiết hóa đơn của tab Doanh thu & Hóa đơn (bấm 1 dòng của bảng 12 cột). Đọc qua getInvoiceDrawer (máy chủ kiểm
// finance.view). Có: mã CON / CUS / PRJ, chứng từ, Account code ("—" tới khi kế toán chốt bảng mã — G5), ngày hóa đơn / ngày ghi nhận /
// ngày thu thực tế, các đợt thu, phân bổ giao dịch NH ↔ chứng từ, lịch sử có sẵn trong DB (G4), đủ 27 cột FO sheet 03. Ghi đợt thu vẫn ở
// trang /finance/invoices/<id> (giữ cho link cũ) — nút cuối drawer.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { ScreenError, ScreenLoading } from "@/components/screen-state";
import { OS_ACTION_CLASS, StatusChip, type StatusTone } from "@/components/os/os-ui";
import { DocLink, useFinFmt, useFinValueLabels } from "@/components/finance/finance-ui";
import { DrawerBlock, DrawerFields, FinDrawer } from "@/components/finance/fin-v4-ui";
import { getInvoiceDrawer } from "@/actions/finance-invoice-drawer";
import { actionErrorMessage } from "@/lib/action-error";
import type { InvoiceRow } from "@/lib/finance/finance-model";
import type { LegRoute } from "@/lib/finance/finance-catalog";
import type { InvoiceStatusCode } from "@/lib/finance/finance-filter-model";
import { formatSheet03, SHEET03_COLUMNS, sheet03Record } from "@/lib/finance/invoice-sheet03-model";
import { revenueStatusCode, type DrawerHistoryItem, type InvoiceDrawerData } from "@/lib/finance/revenue-tab-model";
import { cn } from "@/lib/utils";
import { useAppLocale } from "@/components/i18n/use-format";

export const REVENUE_STATUS_TONE: Record<InvoiceStatusCode, StatusTone> = { PAID: "green", PARTIAL: "yellow", OVERDUE: "red", UNPAID: "gray" };

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: InvoiceDrawerData<InvoiceRow> };

export function InvoiceDrawer({ invoiceId, preview, onClose }: { invoiceId: string; preview: InvoiceRow | null; onClose: () => void }) {
  const t = useTranslations("components.finance.revenueV4.drawer");
  const tStatus = useTranslations("components.finance.revenueV4.status");
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    let alive = true;
    getInvoiceDrawer(invoiceId)
      .then((data) => alive && setState({ status: "ready", data }))
      .catch((err: unknown) => alive && setState({ status: "error", message: actionErrorMessage(err, t("error")) }));
    return () => {
      alive = false;
    };
  }, [invoiceId, attempt, t]);

  const inv = state.status === "ready" ? state.data.invoice : preview;
  const status = inv ? revenueStatusCode(inv) : null;
  return (
    <FinDrawer
      title={inv?.code ?? t("eyebrow")}
      eyebrow={t("eyebrow")}
      closeLabel={t("close")}
      onClose={onClose}
      chips={status ? <StatusChip label={tStatus(status)} tone={REVENUE_STATUS_TONE[status]} /> : undefined}
      footer={
        <Link href={`/finance/invoices/${invoiceId}`} className={OS_ACTION_CLASS}>
          {t("openPage")}
        </Link>
      }
    >
      {state.status === "loading" && <ScreenLoading variant="list" rows={6} label={t("loading")} />}
      {state.status === "error" && <ScreenError message={state.message} onRetry={retry} />}
      {state.status === "ready" && <InvoiceDrawerBody data={state.data} />}
    </FinDrawer>
  );
}

/** Thân drawer hóa đơn — OGS-405: drawer Tab 6 Phải thu & Phải trả dùng lại (phần "Chứng từ gốc"). */
export function InvoiceDrawerBody({ data }: { data: InvoiceDrawerData<InvoiceRow> }) {
  const t = useTranslations("components.finance.revenueV4.drawer");
  const tCol = useTranslations("components.finance.revenueV4.col");
  const tRoute = useTranslations("common.legRoute");
  const f = useFinFmt();
  const vl = useFinValueLabels();
  const locale = useAppLocale();
  const inv = data.invoice;
  const rec = sheet03Record(inv);
  const legDates = [...new Set(data.legs.filter((l) => l.counted).map((l) => l.date))];
  return (
    <>
      <DrawerBlock title={t("codes")}>
        <DrawerFields
          items={[
            { label: t("customer"), value: [inv.customerOnlyName, inv.brandName].filter(Boolean).join(" · ") || null },
            {
              label: t("con"),
              value: inv.contractId ? (
                <Link href={`/finance/contracts/${inv.contractId}`} className="font-semibold text-os-ink hover:underline" title={inv.contractTitle ?? undefined}>
                  {inv.contractCode}
                </Link>
              ) : inv.sourceContractCode ? (
                // OGS-412: Contract_ID gốc của file Nhập Excel — OS chưa có hợp đồng này, giữ để sau gắn lại.
                <span>
                  {inv.sourceContractCode} <span className="text-[11px] font-normal text-amber-700">({t("conNotLinked")})</span>
                </span>
              ) : null,
            },
            { label: t("cus"), value: inv.customerCode },
            {
              label: t("prj"),
              value: inv.projectCode ? (
                <span title={inv.projectName ?? undefined}>{inv.projectCode}</span>
              ) : inv.projectName ? (
                inv.projectName
              ) : inv.sourceProjectCode ? (
                // OGS-446: Project_ID gốc của file Nhập Excel — OS chưa có dự án này, giữ để sau gắn lại.
                <span>
                  {inv.sourceProjectCode} <span className="text-[11px] font-normal text-amber-700">({t("prjNotLinked")})</span>
                </span>
              ) : null,
            },
          ]}
        />
      </DrawerBlock>

      <DrawerBlock title={t("docs")}>
        <DrawerFields
          items={[
            { label: t("invoiceNo"), value: inv.invoiceNo },
            { label: t("docLink"), value: <DocLink url={inv.docUrl} /> },
            { label: t("accountCode"), value: rec["Account_Code (auto)"] },
            { label: tCol("revenueType"), value: vl.revenueType(inv.revenueType) },
          ]}
        />
      </DrawerBlock>

      <DrawerBlock title={t("dates")}>
        <DrawerFields
          items={[
            { label: t("invoiceDate"), value: inv.issueDate ? f.ymd(inv.issueDate) : null },
            { label: t("recognitionDate"), value: inv.revenueRecognitionDate ? f.ymd(inv.revenueRecognitionDate) : null },
            { label: t("collectedDate"), value: legDates.length ? legDates.map((d) => f.ymd(d)).join(", ") : null },
            { label: t("dueDate"), value: inv.dueDate ? f.ymd(inv.dueDate) : null },
          ]}
        />
      </DrawerBlock>

      <DrawerBlock title={t("money")}>
        <DrawerFields
          items={[
            { label: tCol("exVat"), value: f.vnd(inv.amountExVat), num: true },
            { label: tCol("vat"), value: `${f.vnd(inv.gross - inv.amountExVat)} (${inv.vatRate}%)`, num: true },
            { label: tCol("gross"), value: f.vnd(inv.gross), num: true },
            { label: tCol("received"), value: f.vnd(inv.received), num: true },
            { label: tCol("outstanding"), value: f.vnd(inv.outstanding), num: true },
          ]}
        />
      </DrawerBlock>

      <DrawerBlock title={t("legs")}>
        {data.legs.length === 0 ? (
          <p className="text-[12px] text-slate-500">{t("noLegs")}</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {data.legs.map((l) => (
              <li key={l.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 px-3 py-2 text-[12px]">
                <div className="min-w-0">
                  <p className="font-medium text-slate-800">
                    {f.ymd(l.date)} · {tRoute(l.route as LegRoute)}
                  </p>
                  <p className="text-slate-500">
                    {t("legBank")}: {l.bankCode ?? "—"} · {t("legCounted")}: {l.counted ? t("yes") : t("no")}
                  </p>
                  {l.unverified && <p className="text-amber-700">{t("unverified")}</p>}
                  {l.note && <p className="whitespace-pre-wrap break-words text-slate-500">{l.note}</p>}
                </div>
                <span className={cn("shrink-0 font-semibold tabular-nums", l.counted ? "text-slate-900" : "text-slate-500")}>{f.vnd(l.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </DrawerBlock>

      <DrawerBlock title={t("allocations")}>
        {data.allocations.length === 0 ? (
          <p className="text-[12px] text-slate-500">{t("noAllocations")}</p>
        ) : (
          <div className="space-y-2">
            {data.allocations.map((a) => (
              <div key={a.bankId} className="rounded-lg border border-slate-200 px-3 py-2 text-[12px]">
                <p className="font-semibold text-slate-800">
                  {a.bankCode} · {f.ymd(a.bankDate)} · <span className="tabular-nums">{f.vnd(a.bankAmount)}</span>
                </p>
                {a.counterparty && <p className="text-slate-500">{a.counterparty}</p>}
                <ul className="mt-1 space-y-0.5">
                  {a.lines.map((x, i) => (
                    <li key={`${x.code ?? x.docCode}-${i}`} className={cn("flex justify-between gap-3", x.current && "font-semibold text-os-ink")}>
                      <span className="min-w-0 truncate">
                        {x.code ? `${x.code} · ` : ""}
                        {x.docType} {x.docCode}
                        {x.current ? ` (${t("thisInvoice")})` : ""}
                      </span>
                      <span className="shrink-0 tabular-nums">{f.vnd(x.amount)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-[11px] text-slate-500">{t("allocated", { allocated: f.vnd(a.allocated), amount: f.vnd(a.bankAmount) })}</p>
              </div>
            ))}
          </div>
        )}
      </DrawerBlock>

      <DrawerBlock title={t("history")} note={t("historyNote")}>
        <ol className="space-y-1.5">
          {data.history.map((h, i) => (
            <li key={`${h.kind}-${h.at}-${i}`} className="text-[12px]">
              <span className="text-slate-500">{new Date(h.at).toLocaleString(locale === "en" ? "en-GB" : "vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</span>
              {" · "}
              <span className="text-slate-800">{historyText(h, t, f.vnd)}</span>
              {h.actor && <span className="text-slate-500">{` · ${h.actor}`}</span>}
            </li>
          ))}
        </ol>
      </DrawerBlock>

      <DrawerBlock title={t("fo")}>
        <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2">
          {SHEET03_COLUMNS.map((c) => (
            <div key={c} className="min-w-0">
              <dt className="text-[11px] text-slate-500">{c}</dt>
              <dd className="break-words text-[12px] tabular-nums text-slate-800">{formatSheet03(c, rec[c]) || "—"}</dd>
            </div>
          ))}
        </dl>
      </DrawerBlock>
    </>
  );
}

function historyText(h: DrawerHistoryItem, t: (key: string, values?: Record<string, string>) => string, vnd: (n: number) => string): string {
  switch (h.kind) {
    case "created":
      return h.ref ? t("hCreatedFrom", { source: h.ref }) : t("hCreated");
    case "updated":
      return t("hUpdated");
    case "leg":
      return h.ref ? t("hLegBank", { amount: vnd(h.amount ?? 0), bank: h.ref }) : t("hLeg", { amount: vnd(h.amount ?? 0) });
    case "match":
      return t("hMatch", { code: h.ref ?? "—", amount: vnd(h.amount ?? 0) });
  }
}
