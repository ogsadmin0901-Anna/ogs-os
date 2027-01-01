"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ChevronRight, Download, Search, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { downloadXlsx } from "@/components/crm/customer-excel-client";
import { useFormat } from "@/components/i18n/use-format";
import { InsuranceRatesPanel, SalaryPoliciesPanel } from "@/components/hr/salary-settings";
import { SalaryStatusBadge } from "@/components/hr/salary-status-badge";
import { exportSalaryBoard, getSalaryBoard } from "@/actions/hr-salary";
import { actionErrorMessage } from "@/lib/action-error";
import {
  filterBoardRows,
  INSURANCE_KINDS,
  type InsuranceRateView,
  type SalaryBoardData,
  type SalaryBoardRow,
  type SalaryPolicyView,
} from "@/lib/hr/salary-board-model";
import { cn } from "@/lib/utils";

// Tab 6 "Lương & phúc lợi" (OGS-422): bảng lương toàn công ty (mỗi NV 1 dòng — mức đang áp dụng, chưa có thì mức sắp áp dụng), khu
// Chính sách, khu Tỷ lệ BH, xuất Excel. Dữ liệu CHỈ tải qua action getSalaryBoard (máy chủ kiểm quyền lương + ghi log XEM). Bấm 1 dòng →
// ?employee=<id> (lịch sử theo ngày hiệu lực). Từ md trở xuống: bảng đổi thành thẻ (390px không tràn ngang).

type View = "board" | "policy" | "rates";
const VIEWS: readonly View[] = ["board", "policy", "rates"];

export const salaryHref = (employeeId: string) => `/hr/salary?employee=${encodeURIComponent(employeeId)}`;

export function SalaryBoard() {
  const tr = useTranslations("components.hr.salaryBoard");
  const [data, setData] = useState<SalaryBoardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("board");
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const next = await getSalaryBoard();
      if (id === requestId.current) setData(next);
    } catch (err) {
      if (id === requestId.current) setError(actionErrorMessage(err, tr("khongTaiDuoc")));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [tr]);

  useEffect(() => {
    void load();
  }, [load]);

  const setPolicies = (policies: SalaryPolicyView[]) => setData((d) => (d ? { ...d, policies } : d));
  // Đổi tỷ lệ BH → cột BH của bảng đổi theo: tải lại cả bảng.
  const setRates = (rates: InsuranceRateView[]) => {
    setData((d) => (d ? { ...d, rates } : d));
    void load();
  };

  return (
    <div className="space-y-4">
      <p className="text-[12px] text-slate-500">{tr("ghiChu")}</p>
      <div role="tablist" aria-label={tr("khuVuc")} className="flex max-w-full gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1 sm:w-fit">
        {VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            onClick={() => setView(v)}
            className={cn(
              "shrink-0 rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors",
              view === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800",
            )}
          >
            {tr(`view.${v}`)}
          </button>
        ))}
      </div>

      {loading && !data ? (
        <div data-screen-state="loading" aria-busy="true" aria-label={tr("dangTai")} className="space-y-2 rounded-xl border border-slate-200/70 bg-white p-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-5 animate-pulse rounded bg-slate-100" />
          ))}
        </div>
      ) : error && !data ? (
        <div data-screen-state="error" role="alert" className="flex flex-col items-center gap-2 rounded-xl border border-slate-200/70 bg-white px-4 py-10 text-center">
          <p className="text-[13px] text-red-600">{error}</p>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            {tr("thuLai")}
          </Button>
        </div>
      ) : data ? (
        view === "board" ? (
          <BoardView data={data} />
        ) : view === "policy" ? (
          <SalaryPoliciesPanel today={data.today} policies={data.policies} onChange={setPolicies} />
        ) : (
          <InsuranceRatesPanel today={data.today} rates={data.rates} onChange={setRates} />
        )
      ) : null}
    </div>
  );
}

function BoardView({ data }: { data: SalaryBoardData }) {
  const tr = useTranslations("components.hr.salaryBoard");
  const fmt = useFormat();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [exporting, setExporting] = useState(false);
  const rows = useMemo(() => filterBoardRows(data.rows, q), [data.rows, q]);
  const noData = tr("chuaCoDuLieu");
  const money = (v: number | null) => (v == null ? noData : fmt.money(v));

  async function handleExport() {
    setExporting(true);
    try {
      const out = await exportSalaryBoard({ q });
      if (out.rows.length === 0) {
        toast.info(tr("khongCoNhanVienNao"));
        return;
      }
      const cell = (v: number | null) => (v == null ? noData : v);
      const header = [
        tr("col.code"),
        tr("hoTen"),
        tr("col.role"),
        tr("col.base"),
        tr("col.allowance"),
        ...INSURANCE_KINDS.flatMap((kind) => [tr("bhNld", { kind }), tr("bhCty", { kind })]),
        tr("col.bonus"),
        tr("ghiChuThuong"),
        tr("col.effective"),
        tr("col.status"),
      ];
      const body = out.rows.map((r): (string | number)[] => [
        r.code ?? "",
        r.fullName,
        r.role ?? "",
        cell(r.baseSalary),
        cell(r.allowance),
        ...INSURANCE_KINDS.flatMap((k): (string | number)[] => {
          const a = r.insurance[k];
          return a ? [a.employee, a.employer] : [noData, noData];
        }),
        r.effectiveDate ? (r.bonusAmount ?? "") : noData,
        r.bonusNote ?? "",
        r.effectiveDate ? fmt.date(r.effectiveDate) : noData,
        r.status ? tr(`status.${r.status}`) : noData,
      ]);
      const stamp = out.today.replace(/-/g, "");
      await downloadXlsx(`bang-luong_${stamp}.xlsx`, [
        { name: tr("view.board"), rows: [header, ...body], widths: [10, 26, 20, 14, 14, 14, 14, 14, 14, 14, 14, 16, 24, 14, 14] },
      ]);
      toast.success(tr("daXuat", { length: out.rows.length }));
    } catch (err) {
      toast.error(actionErrorMessage(err, tr("khongXuatDuoc")));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tr("timTheoTenMaNV")}
            aria-label={tr("timNhanVien")}
            className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-[13px] outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
          />
        </div>
        <span className="text-[12px] text-slate-500">{tr("soNhanVien", { count: rows.length })}</span>
        <Button variant="outline" size="sm" className="ml-auto" onClick={handleExport} disabled={exporting || data.rows.length === 0}>
          <Download className="size-4" aria-hidden /> {exporting ? tr("dangXuat") : tr("xuatExcel")}
        </Button>
      </div>

      {rows.length === 0 ? (
        <div data-screen-state="empty" className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-slate-200 bg-white px-6 py-12 text-center">
          <Wallet className="size-8 text-slate-300" aria-hidden />
          <p className="text-[13px] text-slate-500">{data.rows.length === 0 ? tr("chuaCoNhanVien") : tr("khongTimThay", { q: q.trim() })}</p>
        </div>
      ) : (
        <>
          {/* Máy tính: bảng 8 cột. */}
          <div className="hidden overflow-x-auto rounded-xl border border-slate-200/70 bg-white md:block">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-slate-100 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-2">{tr("col.code")}</th>
                  <th className="px-3 py-2">{tr("col.role")}</th>
                  <th className="px-3 py-2 text-right">{tr("col.base")}</th>
                  <th className="px-3 py-2 text-right">{tr("col.allowance")}</th>
                  <th className="px-3 py-2" title={tr("bhHint")}>
                    {tr("col.insurance")}
                    <div className="text-[10px] font-normal normal-case tracking-normal text-slate-400">{tr("nldCty")}</div>
                  </th>
                  <th className="px-3 py-2 text-right">{tr("col.bonus")}</th>
                  <th className="px-3 py-2">{tr("col.effective")}</th>
                  <th className="px-3 py-2">{tr("col.status")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.employeeId}
                    onClick={() => router.push(salaryHref(r.employeeId))}
                    className="cursor-pointer border-b border-slate-50 align-top last:border-0 hover:bg-slate-50"
                  >
                    <td className="px-3 py-2">
                      <Link
                        href={salaryHref(r.employeeId)}
                        onClick={(e) => e.stopPropagation()}
                        aria-label={tr("xemLichSu", { name: r.fullName })}
                        className="font-medium text-slate-900 hover:text-blue-600"
                      >
                        {r.code ?? "—"}
                      </Link>
                      <div className="text-[12px] text-slate-500">{r.fullName}</div>
                    </td>
                    <td className="px-3 py-2 text-slate-700">{r.role ?? "—"}</td>
                    <td className={cn("whitespace-nowrap px-3 py-2 text-right tabular-nums", r.baseSalary == null ? "text-slate-400" : "text-slate-800")}>
                      {money(r.baseSalary)}
                    </td>
                    <td className={cn("whitespace-nowrap px-3 py-2 text-right tabular-nums", r.allowance == null ? "text-slate-400" : "text-slate-800")}>
                      {money(r.allowance)}
                    </td>
                    <td className="px-3 py-2">
                      <InsuranceLines row={r} />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <BonusCell row={r} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-700">{r.effectiveDate ? fmt.date(r.effectiveDate) : <span className="text-slate-400">{noData}</span>}</td>
                    <td className="px-3 py-2">{r.status ? <SalaryStatusBadge status={r.status} /> : <span className="text-[12px] text-slate-400">{noData}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Điện thoại / máy tính bảng: mỗi NV 1 thẻ. */}
          <ul className="space-y-2 md:hidden">
            {rows.map((r) => (
              <li key={r.employeeId}>
                <Link
                  href={salaryHref(r.employeeId)}
                  aria-label={tr("xemLichSu", { name: r.fullName })}
                  className="block rounded-xl border border-slate-200/70 bg-white p-3 active:bg-slate-50"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-slate-900">{r.fullName}</p>
                      <p className="truncate text-[12px] text-slate-500">{[r.code, r.role].filter(Boolean).join(" · ") || "—"}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {r.status ? <SalaryStatusBadge status={r.status} /> : <span className="text-[11px] text-slate-400">{noData}</span>}
                      <ChevronRight className="size-4 text-slate-300" aria-hidden />
                    </div>
                  </div>
                  <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12px]">
                    <CardItem label={tr("col.base")} value={money(r.baseSalary)} muted={r.baseSalary == null} />
                    <CardItem label={tr("col.allowance")} value={money(r.allowance)} muted={r.allowance == null} />
                    <div className="col-span-2 min-w-0">
                      <dt className="text-slate-400">
                        {tr("col.insurance")} <span className="text-[10px]">({tr("nldCty")})</span>
                      </dt>
                      <dd>
                        <InsuranceLines row={r} />
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-slate-400">{tr("col.bonus")}</dt>
                      <dd>
                        <BonusCell row={r} />
                      </dd>
                    </div>
                    <CardItem label={tr("col.effective")} value={r.effectiveDate ? fmt.date(r.effectiveDate) : noData} muted={!r.effectiveDate} />
                  </dl>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function CardItem({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-slate-400">{label}</dt>
      <dd className={cn("break-words tabular-nums", muted ? "text-slate-400" : "text-slate-800")}>{value}</dd>
    </div>
  );
}

/** BHXH / BHYT / BHTN: phần NLĐ / phần công ty; thiếu mức đóng hoặc tỷ lệ → "Chưa có dữ liệu". */
function InsuranceLines({ row }: { row: SalaryBoardRow }) {
  const tr = useTranslations("components.hr.salaryBoard");
  const fmt = useFormat();
  return (
    <div className="space-y-0.5 text-[12px]">
      {INSURANCE_KINDS.map((k) => {
        const a = row.insurance[k];
        return (
          <div key={k} className="flex flex-wrap gap-x-1.5">
            <span className="w-10 shrink-0 font-medium text-slate-500">{k}</span>
            {a ? (
              <span className="whitespace-nowrap tabular-nums text-slate-800">
                {fmt.number(a.employee, 0)} / {fmt.number(a.employer, 0)}
              </span>
            ) : (
              <span className="text-slate-400">{tr("chuaCoDuLieu")}</span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function BonusCell({ row }: { row: SalaryBoardRow }) {
  const tr = useTranslations("components.hr.salaryBoard");
  const fmt = useFormat();
  if (!row.effectiveDate) return <span className="text-[12px] text-slate-400">{tr("chuaCoDuLieu")}</span>;
  if (row.bonusAmount == null && !row.bonusNote) return <span className="text-slate-400">—</span>;
  return (
    <div className="min-w-0">
      {row.bonusAmount != null && <div className="whitespace-nowrap tabular-nums text-slate-800">{fmt.money(row.bonusAmount)}</div>}
      {row.bonusNote && <div className="break-words text-[11px] text-slate-500">{row.bonusNote}</div>}
    </div>
  );
}
