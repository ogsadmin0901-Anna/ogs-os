"use client";

import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  commitCustomerImport,
  previewCustomerImport,
  type CustomerExcelMeta,
  type ImportPreview,
  type ImportResult,
} from "@/actions/crm-customer-excel";
import { downloadCustomerTemplate, downloadImportErrors, readCustomerFile } from "@/components/crm/customer-excel-client";
import { actionErrorMessage } from "@/lib/action-error";
import { importStatus, type ImportRow, type ImportStatus } from "@/lib/crm/customer-excel";
import { CustomSelect } from "@/components/custom-select";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Import khách hàng 3 bước (spec 7.3): Tải mẫu + chọn file → Xem trước (lỗi / trùng / hợp lệ) → Kết quả.

type Mode = "skip" | "update";
type Tab = "error" | "duplicate" | "ok";
const PREVIEW_LIMIT = 200;

const STATUS_STYLE: Record<ImportStatus, string> = {
  create: "bg-green-50 text-green-700",
  update: "bg-blue-50 text-blue-700",
  skip: "bg-amber-50 text-amber-700",
  error: "bg-red-50 text-red-700",
};
const STATUS_LABEL = (tr: Translate): Record<ImportStatus, string> => ({ create: tr("taoMoi"), update: tr("capNhat"), skip: tr("boQua"), error: tr("loi") });

export function CustomerImportDialog({ spaceId, meta, onClose }: { spaceId: string; meta: CustomerExcelMeta; onClose: () => void }) {
  const tCustomerExcelClient = useTranslations("components.crm.customerExcelClient");
  const tr = useTranslations("components.crm.customerImportDialog");
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [table, setTable] = useState<string[][] | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [mode, setMode] = useState<Mode>("skip");
  const [tab, setTab] = useState<Tab>("error");
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [dragOver, setDragOver] = useState(false);

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(tr("dangDocFile"));
    setPreview(null);
    setResult(null);
    try {
      const rows = await readCustomerFile(tCustomerExcelClient, file);
      setFileName(file.name);
      setTable(rows);
      setBusy(tr("dangKiemTraDuLieu"));
      const p = await previewCustomerImport(spaceId, rows);
      setPreview(p);
      const hasErrors = p.rows.some((r) => r.errors.length > 0 || r.match.kind === "dupInFile");
      setTab(hasErrors ? "error" : p.rows.some((r) => r.match.kind === "existing") ? "duplicate" : "ok");
    } catch (err) {
      toast.error(actionErrorMessage(err, err instanceof Error ? err.message : tr("khongDocDuocFile")));
      setTable(null);
      setFileName(null);
    } finally {
      setBusy(null);
    }
  }

  const statuses = useMemo(() => {
    if (!preview) return [];
    return preview.rows.map((r) => ({ row: r, ...importStatus({ ...r, data: { custom: {} } } as ImportRow, mode) }));
  }, [preview, mode]);
  const counts = useMemo(() => {
    const c = { error: 0, duplicate: 0, ok: 0, create: 0, update: 0, skip: 0 };
    for (const s of statuses) {
      if (s.status === "error") c.error++;
      else if (s.row.match.kind === "existing") c.duplicate++;
      else c.ok++;
      if (s.status === "create") c.create++;
      if (s.status === "update") c.update++;
      if (s.status === "skip") c.skip++;
    }
    return c;
  }, [statuses]);
  const visible = statuses.filter((s) =>
    tab === "error" ? s.status === "error" : tab === "duplicate" ? s.status !== "error" && s.row.match.kind === "existing" : s.status === "create",
  );

  async function commit() {
    if (!table) return;
    setBusy(tr("dangImportKhach", { value: counts.create + counts.update }));
    try {
      const r = await commitCustomerImport(spaceId, table, mode);
      setResult(r);
      router.refresh();
      toast.success(tr("daImportTaoMoiCap", { created: r.created, updated: r.updated }));
    } catch (err) {
      toast.error(actionErrorMessage(err, tr("importKhongThanhCong")));
    } finally {
      setBusy(null);
    }
  }

  const canCommit = !!preview && !preview.fileError && counts.create + counts.update > 0 && !busy;

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/30 p-4" onClick={busy ? undefined : onClose}>
      <div role="dialog" aria-modal aria-label={tr("importKhachHang")} className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-lg bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 className="text-[16px] font-bold text-slate-900">{tr("importKhachHangTuExcel")}</h2>
          <button type="button" disabled={!!busy} onClick={onClose} aria-label={tr("dong")} className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30">✕</button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {result ? (
            <ResultView result={result} onErrors={() => table && downloadImportErrors(table, result.problems)} />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-[13px] text-slate-600">
                <span className="font-semibold text-slate-800">{tr("buoc1")}</span>
                <button type="button" onClick={() => downloadCustomerTemplate(tCustomerExcelClient, meta)} className="font-medium text-blue-600 hover:underline">{tr("taiFileMau")}</button>
                <span>{tr("dienDuLieuRoiChon")}</span>
              </div>
              <div
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => { e.preventDefault(); setDragOver(false); void pick(e.dataTransfer.files[0]); }}
                onClick={() => !busy && inputRef.current?.click()}
                className={`cursor-pointer rounded-lg border-2 border-dashed px-4 py-6 text-center text-[13px] transition-colors ${dragOver ? "border-blue-400 bg-blue-50" : "border-slate-200 hover:bg-slate-50"}`}
              >
                <input ref={inputRef} type="file" accept=".xlsx" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
                {busy ? <span className="text-slate-500">{busy}</span> : fileName ? (
                  <span><b className="text-slate-800">{fileName}</b> <span className="text-slate-500">{tr("bamDeChonFileKhac")}</span></span>
                ) : <span className="text-slate-500">{tr("keoThaFileVaoDay")} <b className="text-blue-600">{tr("chonFile")}</b></span>}
              </div>

              {preview?.fileError && (
                <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">{preview.fileError}</p>
              )}
              {preview && !preview.fileError && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-3 text-[13px]">
                    <span className="font-semibold text-slate-800">{tr("buoc2")}</span>
                    <span className="text-slate-600">{tr("dongDuLieu", { length: preview.rows.length })}</span>
                    {counts.duplicate > 0 && (
                      <label className="flex items-center gap-2 text-slate-700">
                        {tr("khiTrungKhachCoSan")}
                        <CustomSelect size="sm" value={mode} onChange={(v) => setMode(v === "update" ? "update" : "skip")}
                          options={[
                            { value: "skip", label: tr("boQua") },
                            // Không có quyền sửa khách → chỉ "Bỏ qua" (trước đây hiện mục mờ "cần quyền sửa khách").
                            ...(meta.canUpdate ? [{ value: "update", label: tr("capNhat") }] : []),
                          ]} />
                      </label>
                    )}
                  </div>
                  {preview.ignoredHeaders.length > 0 && (
                    <p className="text-[12px] text-amber-700">{tr("cotKhongNhanRaBo", { value: preview.ignoredHeaders.join(", ") })}</p>
                  )}
                  <div className="flex gap-1 border-b border-slate-200" role="tablist">
                    {([["error", tr("loi2", { error: counts.error })], ["duplicate", tr("trung", { duplicate: counts.duplicate })], ["ok", tr("hopLe", { ok: counts.ok })]] as const).map(([k, label]) => (
                      <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                        className={`-mb-px border-b-2 px-3 py-1.5 text-[12px] font-semibold ${tab === k ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-700"}`}>
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="max-h-[320px] overflow-auto rounded-md border border-slate-200">
                    <table className="w-full text-[12px]">
                      <thead className="sticky top-0 bg-slate-50 text-left text-[11px] uppercase text-slate-500">
                        <tr><th className="px-2 py-1.5">{tr("dong2")}</th><th className="px-2 py-1.5">{tr("ten")}</th><th className="px-2 py-1.5">{tr("sDTEmail")}</th><th className="px-2 py-1.5">{tr("ketQua")}</th></tr>
                      </thead>
                      <tbody>
                        {visible.length === 0 ? (
                          <tr><td colSpan={4} className="px-2 py-6 text-center text-slate-400">{tr("khongCoDongNao")}</td></tr>
                        ) : visible.slice(0, PREVIEW_LIMIT).map((s) => (
                          <tr key={s.row.rowNumber} className="border-t border-slate-100 align-top">
                            <td className="px-2 py-1.5 font-mono text-slate-500">{s.row.rowNumber}</td>
                            <td className="px-2 py-1.5 text-slate-800">{s.row.name ?? "—"}</td>
                            <td className="px-2 py-1.5 text-slate-600">{s.row.phone ?? s.row.email ?? "—"}</td>
                            <td className="px-2 py-1.5">
                              <span className={`mr-1 rounded px-1.5 py-0.5 text-[11px] font-semibold ${STATUS_STYLE[s.status]}`}>{STATUS_LABEL(tr)[s.status]}</span>
                              {s.message && <span className={s.status === "error" ? "text-red-700" : "text-slate-600"}>{s.message}</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {visible.length > PREVIEW_LIMIT && <p className="text-[11px] text-slate-400">{tr("hienDong", { PREVIEW_LIMIT, length: visible.length })}</p>}
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-100 px-6 py-4">
          {result ? (
            <button type="button" onClick={onClose} className="rounded-md bg-blue-600 px-5 py-2 text-[13px] font-semibold text-white hover:bg-blue-700">{tr("xong")}</button>
          ) : (
            <>
              {preview && !preview.fileError && (
                <span className="mr-auto text-[12px] text-slate-500">
                  {tr("seTaoCapNhatBo", { create: counts.create, update: counts.update, skip: counts.skip, error: counts.error })}
                </span>
              )}
              <button type="button" disabled={!!busy} onClick={onClose} className="rounded-md px-4 py-2 text-[13px] font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50">{tr("huy")}</button>
              <button type="button" disabled={!canCommit} onClick={commit}
                className="rounded-md bg-blue-600 px-5 py-2 text-[13px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
                {busy && preview ? busy : tr("xacNhanImport")}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function ResultView({ result, onErrors }: { result: ImportResult; onErrors: () => void }) {
  const tr = useTranslations("components.crm.customerImportDialog");
  const tiles = [
    { label: tr("taoMoi"), value: result.created, cls: "text-green-700" },
    { label: tr("capNhat"), value: result.updated, cls: "text-blue-700" },
    { label: tr("boQua"), value: result.skipped, cls: "text-amber-700" },
    { label: tr("loi"), value: result.failed, cls: "text-red-700" },
  ];
  return (
    <div className="space-y-4">
      <p className="text-[13px] font-semibold text-slate-800">{tr("buoc3KetQuaImport")}</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
            <div className="text-[11px] font-medium uppercase text-slate-500">{t.label}</div>
            <div className={`mt-0.5 text-[20px] font-bold tabular-nums ${t.cls}`}>{t.value}</div>
          </div>
        ))}
      </div>
      {result.problems.length > 0 && (
        <button type="button" onClick={onErrors} className="text-[13px] font-medium text-blue-600 hover:underline">
          {tr("taiFileLoiDongBo", { length: result.problems.length })}
        </button>
      )}
    </div>
  );
}
