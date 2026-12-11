"use client";

import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { commitDealImport, previewDealImport, type DealImportPreview, type DealImportResult } from "@/actions/crm-deal-import";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { EmptyOptionAvatar, personOption } from "@/components/ui/person-option";
import { downloadImportErrors, downloadXlsx, readCustomerFile } from "@/components/crm/customer-excel-client";
import { actionErrorMessage } from "@/lib/action-error";
import { DEAL_TEMPLATE_HEADERS, type DealImportMapping } from "@/lib/crm/deal-import";
import { formatMoneyPlain } from "@/lib/sales/money";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Import deal từ file Sale Funnel (Jira CRM export) hoặc file mẫu: 1) chọn file → 2) ghép giá trị (Trạng thái → stage,
// Lead Product → Product line, Nguồn → nguồn lead, Người thực hiện → thành viên) + xem trước → 3) kết quả.

type Tab = "error" | "skip" | "create" | "update";
type MapGroup = keyof DealImportMapping;
const LOCKED_DEAL_HINT = (t: Translate) => (t("dealCuaNguoiKhacCan"));
const PREVIEW_LIMIT = 200;

const GROUPS = (t: Translate): { key: MapGroup; title: string; hint: string; empty: string }[] => ([
  { key: "statuses", title: t("trangThaiStage"), hint: t("dealVaoStageNaoTren"), empty: t("khongCoStage") },
  { key: "products", title: t("leadProductProductLine"), hint: t("productLineCuaDeal"), empty: t("khongGan") },
  { key: "sources", title: t("nguonKhachNguonLead"), hint: t("themNguonMoiOSettings"), empty: t("chuaGan") },
  { key: "owners", title: t("nguoiThucHienThanhVien"), hint: t("nguoiPhuTrachNguoiMang"), empty: t("chuaGan") },
]);

// i18n-ignore — dòng mẫu là DỮ LIỆU ví dụ của file Excel (cùng tiêu đề cột tiếng Việt mà bộ đọc file nhận), không phải chữ giao diện.
async function downloadTemplate() {
  await downloadXlsx("mau-import-deal.xlsx", [{
    name: "Deal",
    rows: [
      [...DEAL_TEMPLATE_HEADERS],
      ["", "Công ty Ánh Dương — gói triển khai", "Công ty Ánh Dương", "0912345678", "Cần Thơ", "Gói chuẩn", 60000000, 22000000, "Fanpage", "05/10/2026", "", "Follow up / Demo / Quotation", "", 30, "", "Gửi báo giá", ""],
    ],
    widths: DEAL_TEMPLATE_HEADERS.map((h) => Math.max(14, h.length + 4)),
  }]);
}

export function DealImportDialog({ spaceId, onClose }: { spaceId: string; onClose: () => void }) {
  const t = useTranslations("components.crm.dealImportDialog");
  const tCustomerExcelClient = useTranslations("components.crm.customerExcelClient");
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [table, setTable] = useState<string[][] | null>(null);
  const [preview, setPreview] = useState<DealImportPreview | null>(null);
  const [mapping, setMapping] = useState<DealImportMapping | null>(null);
  const [mode, setMode] = useState<"update" | "skip">("update");
  const [tab, setTab] = useState<Tab>("create");
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<DealImportResult | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(t("dangDocFile"));
    setPreview(null); setResult(null);
    try {
      const rows = await readCustomerFile(tCustomerExcelClient, file);
      setFileName(file.name); setTable(rows);
      setBusy(t("dangKiemTraDuLieu"));
      const p = await previewDealImport(spaceId, rows);
      setPreview(p);
      setMapping(p.suggested);
      if (!p.canUpdate) setMode("skip");
      setTab(p.rows.some((r) => r.errors.length) ? "error" : "create");
    } catch (err) {
      toast.error(actionErrorMessage(err, err instanceof Error ? err.message : t("khongDocDuocFile")));
      setTable(null); setFileName(null);
    } finally {
      setBusy(null);
    }
  }

  const groups = useMemo(() => {
    if (!preview) return [];
    const o = preview.options;
    const opts: Record<MapGroup, CustomSelectOption[]> = {
      statuses: o.stages.map((s) => ({ value: s.id, label: `${s.name} · ${s.phase}` })),
      products: o.products.map((p) => ({ value: p.id, label: p.name })),
      sources: o.sources.map((s) => ({ value: s.id, label: s.name })),
      owners: o.members.map((m) => personOption(m)),
    };
    return GROUPS(t).map((g) => ({ ...g, values: preview.distinct[g.key], options: opts[g.key] })).filter((g) => g.values.length > 0);
  }, [preview, t]);

  // Deal có sẵn của người khác (`locked` — thiếu "Sửa việc của người khác"): chế độ Cập nhật → dòng lỗi (server cũng chặn).
  const lockedInUpdate = (r: DealImportPreview["rows"][number]) => mode === "update" && r.exists && r.locked;
  const classify = (r: DealImportPreview["rows"][number]): Tab =>
    r.errors.length || lockedInUpdate(r) ? "error" : r.skip ? "skip" : r.exists ? (mode === "update" ? "update" : "skip") : "create";
  const counts = useMemo(() => {
    const c: Record<Tab, number> = { error: 0, skip: 0, create: 0, update: 0 };
    preview?.rows.forEach((r) => c[classify(r)]++);
    return c;
  }, [preview, mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const unmappedStatuses = mapping && preview ? preview.distinct.statuses.filter((s) => !mapping.statuses[s]).length : 0;
  const visible = preview?.rows.filter((r) => classify(r) === tab) ?? [];

  async function commit() {
    if (!table || !mapping) return;
    setBusy(t("dangImportDeal", { value: counts.create + counts.update }));
    try {
      const r = await commitDealImport(spaceId, table, mapping, mode);
      setResult(r);
      router.refresh();
      toast.success(t("daImportDealMoiCap", { created: r.created, updated: r.updated }));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("importKhongThanhCong")));
    } finally {
      setBusy(null);
    }
  }

  const canCommit = !!preview && !preview.fileError && counts.create + counts.update > 0 && !busy;

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/30 p-4" onClick={busy ? undefined : onClose}>
      <div role="dialog" aria-modal aria-label={t("importDeal")} className="flex max-h-[92vh] w-full max-w-4xl flex-col rounded-lg bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-[16px] font-bold text-slate-900">{t("importDealSaleFunnel")}</h2>
            <p className="text-[12px] text-slate-500">{t("nhanFileExportJiraCRM")}</p>
          </div>
          <button type="button" disabled={!!busy} onClick={onClose} aria-label={t("dong")} className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30">✕</button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {result ? (
            <div className="space-y-4">
              <p className="text-[13px] font-semibold text-slate-800">{t("buocKetQuaImport")}</p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {([[t("dealMoi"), result.created, "text-green-700"], [t("capNhat"), result.updated, "text-blue-700"], [t("boQua"), result.skipped, "text-amber-700"], [t("loi"), result.failed, "text-red-700"], [t("khachMoi"), result.customersCreated, "text-slate-800"]] as const).map(([l, v, c]) => (
                  <div key={l} className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
                    <div className="text-[11px] font-medium uppercase text-slate-500">{l}</div>
                    <div className={`mt-0.5 text-[20px] font-bold tabular-nums ${c}`}>{v}</div>
                  </div>
                ))}
              </div>
              {result.problems.length > 0 && table && (
                <button type="button" onClick={() => downloadImportErrors(table, result.problems)} className="text-[13px] font-medium text-blue-600 hover:underline">
                  {t("taiFileCacDongBo", { length: result.problems.length })}
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-[13px] text-slate-600">
                <span className="font-semibold text-slate-800">{t("buoc")}</span>
                <span>{t("chonFileXlsxExportTu")}</span>
                <button type="button" onClick={downloadTemplate} className="font-medium text-blue-600 hover:underline">{t("taiFileMau")}</button>
              </div>
              <div onClick={() => !busy && inputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void pick(e.dataTransfer.files[0]); }}
                className="cursor-pointer rounded-lg border-2 border-dashed border-slate-200 px-4 py-5 text-center text-[13px] hover:bg-slate-50">
                <input ref={inputRef} type="file" accept=".xlsx" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
                {busy && !preview ? <span className="text-slate-500">{busy}</span> : fileName
                  ? <span><b className="text-slate-800">{fileName}</b> <span className="text-slate-500">{t("bamDeChonFileKhac")}</span></span>
                  : <span className="text-slate-500">{t("keoThaFileVaoDay")} <b className="text-blue-600">{t("chonFile")}</b></span>}
              </div>

              {preview?.fileError && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">{preview.fileError}</p>}

              {preview && !preview.fileError && mapping && (
                <>
                  <div className="space-y-3">
                    <p className="text-[13px]"><span className="font-semibold text-slate-800">{t("buocB")}</span> <span className="text-slate-600">{t("ghepGiaTriTrongFile")}</span></p>
                    <div className="grid gap-3 md:grid-cols-2">
                      {groups.map((g) => (
                        <div key={g.key} className="rounded-lg border border-slate-200 p-3">
                          <p className="text-[12px] font-semibold text-slate-800">{g.title}</p>
                          <p className="mb-2 text-[11px] text-slate-500">{g.hint}</p>
                          <div className="space-y-1.5">
                            {g.values.map((v) => (
                              <div key={v} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] items-center gap-2">
                                <span className="truncate text-[12px] text-slate-700" title={v}>{v}</span>
                                <CustomSelect size="sm" value={mapping[g.key][v] ?? ""} placeholder={g.empty}
                                  onChange={(id) => setMapping((m) => (m ? { ...m, [g.key]: { ...m[g.key], [v]: id } } : m))}
                                  options={[{ value: "", label: g.empty, leading: g.key === "owners" ? <EmptyOptionAvatar /> : undefined }, ...g.options]} />
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                    {unmappedStatuses > 0 && (
                      <p className="text-[12px] text-amber-700">{t("trangThaiChuaGhepStage", { unmappedStatuses })}</p>
                    )}
                    {preview.ignoredHeaders.length > 0 && (
                      <p className="text-[11px] text-slate-500">{t("cotKhongDung", { value: preview.ignoredHeaders.join(", ") })}</p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-3 text-[13px]">
                      <span className="text-slate-600">{t("dongB", { length: preview.rows.length })}</span>
                      {preview.rows.some((r) => r.exists) && (
                        <label className="flex items-center gap-2 text-slate-700">
                          {t("dealDaCoCungMa")}
                          <CustomSelect size="sm" value={mode} onChange={(v) => setMode(v === "update" ? "update" : "skip")}
                            options={[
                              // Không có quyền sửa deal → chỉ "Bỏ qua".
                              ...(preview.canUpdate ? [{ value: "update", label: t("capNhatTheoFile") }] : []),
                              { value: "skip", label: t("boQua") },
                            ]} />
                        </label>
                      )}
                    </div>
                    <div className="flex gap-1 border-b border-slate-200" role="tablist">
                      {([["create", t("taoMoi")], ["update", t("capNhat")], ["skip", t("boQua")], ["error", t("loi")]] as const).map(([k, l]) => (
                        <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                          className={`-mb-px border-b-2 px-3 py-1.5 text-[12px] font-semibold ${tab === k ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-700"}`}>
                          {l} ({counts[k]})
                        </button>
                      ))}
                    </div>
                    <div className="max-h-[260px] overflow-auto rounded-md border border-slate-200">
                      <table className="w-full text-[12px]">
                        <thead className="sticky top-0 bg-slate-50 text-left text-[11px] uppercase text-slate-500">
                          <tr><th className="px-2 py-1.5">{t("dongC")}</th><th className="px-2 py-1.5">{t("ma")}</th><th className="px-2 py-1.5">{t("deal")}</th><th className="px-2 py-1.5">{t("khach")}</th><th className="px-2 py-1.5">{t("trangThai")}</th><th className="px-2 py-1.5 text-right">{t("doanhThu")}</th><th className="px-2 py-1.5 text-right">GP</th></tr>
                        </thead>
                        <tbody>
                          {visible.length === 0 ? (
                            <tr><td colSpan={7} className="px-2 py-6 text-center text-slate-400">{t("khongCoDongNao")}</td></tr>
                          ) : visible.slice(0, PREVIEW_LIMIT).map((r) => (
                            <tr key={r.rowNumber} className="border-t border-slate-100 align-top">
                              <td className="px-2 py-1.5 font-mono text-slate-500">{r.rowNumber}</td>
                              <td className="px-2 py-1.5 font-mono text-slate-500">{r.key ?? "—"}</td>
                              <td className="px-2 py-1.5 text-slate-800">
                                {r.title || "—"}
                                {(r.errors.length > 0 || r.skip) && <span className={`block text-[11px] ${r.errors.length ? "text-red-700" : "text-amber-700"}`}>{r.errors.join("; ") || r.skip}</span>}
                                {lockedInUpdate(r) && <span className="block text-[11px] text-red-700">{LOCKED_DEAL_HINT(t)}</span>}
                              </td>
                              <td className="px-2 py-1.5 text-slate-600">{r.customer ?? "—"}</td>
                              <td className="px-2 py-1.5 text-slate-600">{r.status ?? "—"}</td>
                              <td className="px-2 py-1.5 text-right tabular-nums">{r.revenue != null ? formatMoneyPlain(r.revenue) : "—"}</td>
                              <td className="px-2 py-1.5 text-right tabular-nums">{r.gp != null ? formatMoneyPlain(r.gp) : "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {visible.length > PREVIEW_LIMIT && <p className="text-[11px] text-slate-400">{t("hienDong", { PREVIEW_LIMIT, length: visible.length })}</p>}
                  </div>
                </>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-100 px-6 py-4">
          {result ? (
            <button type="button" onClick={onClose} className="rounded-md bg-blue-600 px-5 py-2 text-[13px] font-semibold text-white hover:bg-blue-700">{t("xong")}</button>
          ) : (
            <>
              {preview && !preview.fileError && (
                <span className="mr-auto text-[12px] text-slate-500">{t("seTaoCapNhatBo", { create: counts.create, update: counts.update, skip: counts.skip, error: counts.error })}</span>
              )}
              <button type="button" disabled={!!busy} onClick={onClose} className="rounded-md px-4 py-2 text-[13px] font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50">{t("huy")}</button>
              <button type="button" disabled={!canCommit} onClick={commit} className="rounded-md bg-blue-600 px-5 py-2 text-[13px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
                {busy && preview ? busy : t("xacNhanImport")}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
