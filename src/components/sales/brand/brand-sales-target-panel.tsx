"use client";

import { useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Download, LoaderCircle, Upload } from "lucide-react";
import { KpiCard, KpiGrid, OS_INPUT_CLASS, SectionCard } from "@/components/os/os-ui";
import { CustomSelect } from "@/components/custom-select";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { InlineLoadError } from "@/components/screen-state";
import { BTN_OUTLINE, BTN_SOLID } from "@/components/sales/customer/customer-styles";
import { useAppLocale, useFormat } from "@/components/i18n/use-format";
import { cn } from "@/lib/utils";
import {
  MONTH_COUNT,
  TARGET_ROW_LABEL,
  formatSalesPct,
  groupDigits,
  type BrandSalesView,
  type SalesMonthRow,
  type TargetIssueDto,
} from "@/lib/crm/brand-sales-target-model";

// Tab "Mục tiêu GMV/NMV" của trang Nhãn (OGS-213) — "Mục tiêu NMV của Nhãn", KHÁC ô "NMV target" của Deal / dự án. Dữ liệu đầu do máy
// chủ nạp (brandSalesViewFor); đổi năm / upload / lưu gọi API /api/v1/brands/<id>/sales-targets…, máy chủ kiểm quyền lại (giao diện chỉ
// ẩn nút): ghi = Commercial Manager / Staff; CEO chỉ xem.
//  - Chọn năm (năm trước / năm nay / năm sau). Khối Mục tiêu: Tải file mẫu, Upload file mục tiêu (đã có mục tiêu → hỏi "Thay mục tiêu cũ?");
//    file sai → danh sách lỗi theo dòng, không ghi gì.
//  - Bảng 12 tháng: Mục tiêu · Thực tế · % của GMV và NMV, hàng Lũy kế (cách A); ô Thực tế nhập được khi có quyền ghi, nút Lưu ghi cả bảng.
//  - Chart cột mục tiêu / đường thực tế, nút chuyển GMV / NMV (mặc định NMV). Lịch sử upload mới nhất trước.

const BrandSalesTargetChart = dynamic(() => import("./brand-sales-target-chart").then((m) => m.BrandSalesTargetChart), {
  ssr: false,
  loading: () => <div className="h-full animate-pulse rounded-md bg-slate-50 motion-reduce:animate-none" />,
});

type Metric = "gmv" | "nmv";
type Draft = Record<number, { gmv: string; nmv: string }>;

const NUM = "px-2 py-2 text-right tabular-nums whitespace-nowrap";

async function readJson(res: Response): Promise<{ data?: unknown; error?: string } | null> {
  return (await res.json().catch(() => null)) as { data?: unknown; error?: string } | null;
}

export function BrandSalesTargetPanel({ initial }: { initial: BrandSalesView }) {
  const t = useTranslations("components.sales.brandPage.salesTarget");
  const locale = useAppLocale();
  const fmt = useFormat();
  const [view, setView] = useState(initial);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(() => draftOf(initial, locale));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [issues, setIssues] = useState<TargetIssueDto[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [pending, setPending] = useState<File | null>(null);
  const [metric, setMetric] = useState<Metric>("nmv");
  const fileRef = useRef<HTMLInputElement>(null);
  const base = `/api/v1/brands/${view.brand.id}`;
  const money = (n: number | null) => (n === null ? "—" : fmt.number(n, 0));
  const pct = (p: number | null) => formatSalesPct(p, locale);

  const apply = (next: BrandSalesView) => {
    setView(next);
    setDraft(draftOf(next, locale));
    setDirty(false);
  };

  // ---------- Đổi năm ----------

  const loadYear = async (year: number) => {
    setLoading(true);
    setLoadError(null);
    setIssues([]);
    setUploadError(null);
    setSaveError(null);
    try {
      const res = await fetch(`${base}/sales-targets?year=${year}`, { cache: "no-store" });
      const body = await readJson(res);
      if (!res.ok || !body?.data) throw new Error(body?.error || t("khongTaiDuoc"));
      apply(body.data as BrandSalesView);
    } catch (err) {
      setLoadError(err instanceof Error && err.message ? err.message : t("khongTaiDuoc"));
    } finally {
      setLoading(false);
    }
  };

  // ---------- Upload ----------

  const pickFile = (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = "";
    if (!file) return;
    if (view.has_target) setPending(file);
    else void upload(file);
  };

  const upload = async (file: File) => {
    setPending(null);
    setUploading(true);
    setIssues([]);
    setUploadError(null);
    try {
      const form = new FormData();
      form.append("year", String(view.year));
      form.append("file", file);
      const res = await fetch(`${base}/sales-targets`, { method: "POST", body: form });
      const body = await readJson(res);
      const data = body?.data as { ok: true; view: BrandSalesView } | { ok: false; issues: TargetIssueDto[] } | undefined;
      if (res.status === 422 && data && !data.ok) {
        setIssues(data.issues);
        return;
      }
      if (!res.ok || !data || !data.ok) throw new Error(body?.error || t("khongUploadDuoc"));
      apply(data.view);
      toast.success(t("daCapNhat", { year: data.view.year }));
    } catch (err) {
      setUploadError(err instanceof Error && err.message ? err.message : t("khongUploadDuoc"));
    } finally {
      setUploading(false);
    }
  };

  const issueText = (i: TargetIssueDto): string => {
    const label = i.metric ? TARGET_ROW_LABEL[i.metric] : "";
    const col = i.col === null ? "" : i.col === 0 ? t("cotChiTieu") : i.col === MONTH_COUNT + 1 ? t("cotTongNam") : t("cotThang", { month: i.col });
    const where = i.row === null ? "" : label ? t("loi.dongCoNhan", { row: i.row, label }) : t("loi.dong", { row: i.row });
    const cell = i.col === null || i.row === null ? where : t("loi.oCot", { where, col });
    switch (i.code) {
      case "not_xlsx":
      case "too_big":
      case "empty_sheet":
        return t(`loi.${i.code}`);
      case "missing_label":
        return t("loi.missing_label", { label });
      case "bad_header":
        return t("loi.bad_header", { where: cell, expected: col, value: i.value || t("loi.trong") });
      case "unknown_label":
        return t("loi.unknown_label", { where, value: i.value || t("loi.trong") });
      case "duplicate_label":
        return t("loi.duplicate_label", { where, label, first: i.first_row ?? "" });
      case "total_mismatch":
        return t("loi.total_mismatch", { where: cell, expected: money(i.expected) });
      case "not_number":
        return t("loi.not_number", { where: cell, value: i.value ?? "" });
      default:
        return t(`loi.${i.code}`, { where: cell });
    }
  };

  // ---------- Lưu số thực tế ----------

  const setCell = (month: number, m: Metric, raw: string) => {
    setDraft((d) => ({ ...d, [month]: { ...d[month], [m]: groupDigits(raw, locale) } }));
    setDirty(true);
    setSaveError(null);
  };

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const rows = view.rows.map((r) => ({
        month: r.month,
        gmv_actual: digitsOrNull(draft[r.month]?.gmv),
        nmv_actual: digitsOrNull(draft[r.month]?.nmv),
      }));
      const res = await fetch(`${base}/sales-actuals`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ year: view.year, rows }),
      });
      const body = await readJson(res);
      if (!res.ok || !body?.data) throw new Error(body?.error || t("khongLuuDuoc"));
      apply(body.data as BrandSalesView);
      toast.success(t("daLuu"));
    } catch (err) {
      // Lưu lỗi: giữ nguyên số đang nhập.
      setSaveError(err instanceof Error && err.message ? err.message : t("khongLuuDuoc"));
    } finally {
      setSaving(false);
    }
  };

  // ---------- Giao diện ----------

  const yearOptions = view.years.map((y) => ({ value: String(y), label: String(y) }));
  const busy = loading || uploading || saving;

  const actualCell = (r: SalesMonthRow, m: Metric) => {
    if (!view.can_write) return money(m === "gmv" ? r.gmv_actual : r.nmv_actual);
    return (
      <input
        type="text"
        inputMode="numeric"
        aria-label={t(m === "gmv" ? "nhapThucTeGmv" : "nhapThucTeNmv", { month: r.month })}
        className={cn(OS_INPUT_CLASS, "h-8 w-[130px] text-right tabular-nums")}
        value={draft[r.month]?.[m] ?? ""}
        disabled={busy}
        onChange={(e) => setCell(r.month, m, e.target.value)}
      />
    );
  };

  return (
    <div className="min-w-0" data-brand-sales-target>
      <SectionCard
        title={t("tieuDe")}
        subtitle={t("ghiChu")}
        action={
          <div className="flex items-center gap-2">
            <span className="text-[12px] text-os-muted">{t("nam")}</span>
            <CustomSelect
              value={String(view.year)}
              onChange={(v) => void loadYear(Number(v))}
              options={yearOptions}
              disabled={busy}
              size="sm"
              aria-label={t("chonNam")}
            />
            {loading && <LoaderCircle size={14} className="animate-spin text-os-muted" aria-hidden />}
          </div>
        }
      >
        {loadError ? (
          <InlineLoadError message={loadError} onRetry={() => void loadYear(view.year)} />
        ) : view.has_target && view.target_totals ? (
          <KpiGrid cols={4}>
            <KpiCard label={t("tongMucTieuGmv", { year: view.year })} value={money(view.target_totals.gmv)} />
            <KpiCard label={t("tongMucTieuNmv", { year: view.year })} value={money(view.target_totals.nmv)} />
            <KpiCard label={t("luyKeGmv")} value={pct(view.cumulative.gmv.pct)} hint={t("luyKeGoiY", { count: view.cumulative.gmv.months })} />
            <KpiCard label={t("luyKeNmv")} value={pct(view.cumulative.nmv.pct)} hint={t("luyKeGoiY", { count: view.cumulative.nmv.months })} />
          </KpiGrid>
        ) : (
          <p data-screen-state="empty" className="rounded-lg border border-dashed border-os-line px-3 py-6 text-center text-[13px] text-os-muted">
            {t("chuaCoMucTieu", { year: view.year })}
          </p>
        )}
      </SectionCard>

      <SectionCard
        title={t("khoiMucTieu", { year: view.year })}
        subtitle={t("khoiMucTieuGoiY")}
        action={
          <>
            <a href={`${base}/sales-targets/template`} download className={BTN_OUTLINE}>
              <Download size={14} aria-hidden />
              {t("taiFileMau")}
            </a>
            {view.can_write && (
              <>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  className="hidden"
                  onChange={(e) => pickFile(e.target.files?.[0])}
                />
                <button type="button" className={BTN_SOLID} disabled={busy} onClick={() => fileRef.current?.click()}>
                  {uploading ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Upload size={14} aria-hidden />}
                  {t("uploadFile")}
                </button>
              </>
            )}
          </>
        }
      >
        {issues.length > 0 && (
          <div role="alert" className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-800">
            <p className="font-semibold">{t("fileCoLoi", { count: issues.length })}</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {issues.map((i, k) => (
                <li key={k}>{issueText(i)}</li>
              ))}
            </ul>
          </div>
        )}
        {uploadError && (
          <p role="alert" className="mb-3 text-[13px] text-os-danger">
            {uploadError}
          </p>
        )}
        <h3 className="mb-2 text-[13px] font-semibold text-os-ink">{t("lichSu")}</h3>
        {view.uploads.length === 0 ? (
          <p className="text-[13px] text-os-muted">{t("chuaCoLichSu")}</p>
        ) : (
          <ul className="divide-y divide-os-line rounded-lg border border-os-line" data-sales-uploads>
            {view.uploads.map((u, k) => (
              <li key={u.id} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2 text-[13px]">
                <span className="min-w-0 flex-1 truncate font-medium text-os-ink" title={u.file_name}>
                  {u.file_name}
                </span>
                <span className="text-os-muted">{u.uploaded_by ?? t("khongRo")}</span>
                <span className="tabular-nums text-os-muted">{fmt.dateTime(u.uploaded_at)}</span>
                {k === 0 && <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700">{t("dangDung")}</span>}
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <SectionCard
        title={t("bang12Thang", { year: view.year })}
        subtitle={view.can_write ? t("bangGoiYGhi") : t("bangGoiYXem")}
        action={
          view.can_write ? (
            <button type="button" className={BTN_SOLID} disabled={!dirty || busy} onClick={() => void save()}>
              {saving && <LoaderCircle size={14} className="animate-spin" aria-hidden />}
              {t("luu")}
            </button>
          ) : undefined
        }
      >
        {saveError && (
          <p role="alert" className="mb-3 text-[13px] text-os-danger">
            {saveError}
          </p>
        )}
        <div className="min-w-0 overflow-x-auto rounded-lg border border-os-line">
          <table className="w-full min-w-[980px] border-collapse text-[13px]" data-sales-table>
            <thead className="bg-os-soft text-[12px] text-os-muted">
              <tr>
                <Th className="text-left">{t("thang")}</Th>
                <Th>{t("mucTieuGmv")}</Th>
                <Th>{t("thucTeGmv")}</Th>
                <Th>%</Th>
                <Th>{t("mucTieuNmv")}</Th>
                <Th>{t("thucTeNmv")}</Th>
                <Th>%</Th>
                <Th className="text-left">{t("nguoiSua")}</Th>
              </tr>
            </thead>
            <tbody>
              {view.rows.map((r) => (
                <tr key={r.month} className={cn("border-t border-os-line", view.current_month === r.month && "bg-blue-50/40")}>
                  <td className="whitespace-nowrap px-2 py-2 font-medium text-os-ink">{t("cotThang", { month: r.month })}</td>
                  <td className={NUM}>{money(r.gmv_target)}</td>
                  <td className={NUM}>{actualCell(r, "gmv")}</td>
                  <td className={NUM}>{pct(r.gmv_pct)}</td>
                  <td className={NUM}>{money(r.nmv_target)}</td>
                  <td className={NUM}>{actualCell(r, "nmv")}</td>
                  <td className={NUM}>{pct(r.nmv_pct)}</td>
                  <td className="px-2 py-2 text-[12px] text-os-muted">
                    {r.updated_at ? (
                      <span className="block min-w-[140px]">
                        <span className="block truncate">{r.updated_by ?? t("khongRo")}</span>
                        <span className="tabular-nums">{fmt.dateTime(r.updated_at)}</span>
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
              <tr className="border-t-2 border-os-line bg-os-soft font-semibold text-os-ink" data-sales-cumulative>
                <td className="px-2 py-2">{t("luyKe")}</td>
                <td className={NUM}>{view.cumulative.gmv.months > 0 ? money(view.cumulative.gmv.target) : "—"}</td>
                <td className={NUM}>{view.cumulative.gmv.months > 0 ? money(view.cumulative.gmv.actual) : "—"}</td>
                <td className={NUM}>{pct(view.cumulative.gmv.pct)}</td>
                <td className={NUM}>{view.cumulative.nmv.months > 0 ? money(view.cumulative.nmv.target) : "—"}</td>
                <td className={NUM}>{view.cumulative.nmv.months > 0 ? money(view.cumulative.nmv.actual) : "—"}</td>
                <td className={NUM}>{pct(view.cumulative.nmv.pct)}</td>
                <td className="px-2 py-2 text-[12px] font-normal text-os-muted">{t("luyKeCach")}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </SectionCard>

      <SectionCard
        title={t("bieuDo", { year: view.year })}
        subtitle={t("bieuDoGoiY")}
        action={
          <div role="group" aria-label={t("chonChiTieu")} className="inline-flex rounded-md border border-os-line p-0.5">
            {(["gmv", "nmv"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={metric === m}
                onClick={() => setMetric(m)}
                className={cn(
                  "h-7 rounded px-3 text-[12px] font-semibold transition-colors",
                  metric === m ? "bg-os-primary text-white" : "text-os-muted hover:bg-slate-50",
                )}
              >
                {m.toUpperCase()}
              </button>
            ))}
          </div>
        }
      >
        <div className="h-[280px] min-w-0" data-sales-chart={metric}>
          <BrandSalesTargetChart rows={view.rows} metric={metric} />
        </div>
      </SectionCard>

      <ConfirmDialog
        open={pending !== null}
        title={t("thayMucTieuCu")}
        description={t("thayMucTieuCuMoTa", { year: view.year })}
        confirmLabel={t("thay")}
        variant="danger"
        onConfirm={() => pending && void upload(pending)}
        onCancel={() => setPending(null)}
      />
    </div>
  );
}

function Th({ children, className }: { children: ReactNode; className?: string }) {
  return <th className={cn("whitespace-nowrap px-2 py-2 text-right font-medium", className)}>{children}</th>;
}

function draftOf(view: BrandSalesView, locale: "vi" | "en"): Draft {
  const out: Draft = {};
  for (const r of view.rows) {
    out[r.month] = {
      gmv: r.gmv_actual === null ? "" : groupDigits(String(r.gmv_actual), locale),
      nmv: r.nmv_actual === null ? "" : groupDigits(String(r.nmv_actual), locale),
    };
  }
  return out;
}

/** Ô nhập → số (bỏ dấu ngăn nghìn); trống → null (= chưa có số). */
function digitsOrNull(s: string | undefined): number | null {
  const d = (s ?? "").replace(/\D/g, "");
  return d === "" ? null : Number(d);
}
