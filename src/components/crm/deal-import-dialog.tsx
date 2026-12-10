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

// Import deal từ file Sale Funnel (Jira CRM export) hoặc file mẫu: 1) chọn file → 2) ghép giá trị (Trạng thái → stage,
// Lead Product → Product line, Nguồn → nguồn lead, Người thực hiện → thành viên) + xem trước → 3) kết quả.

type Tab = "error" | "skip" | "create" | "update";
type MapGroup = keyof DealImportMapping;
const LOCKED_DEAL_HINT = "Deal của người khác — cần quyền “Sửa việc của người khác” để cập nhật";
const PREVIEW_LIMIT = 200;

const GROUPS: { key: MapGroup; title: string; hint: string; empty: string }[] = [
  { key: "statuses", title: "Trạng thái → Stage", hint: "Deal vào stage nào trên Pipeline (phase Won / Lost lấy theo stage)", empty: "— Không có stage —" },
  { key: "products", title: "Lead Product → Product line", hint: "Product line của deal", empty: "— Không gắn —" },
  { key: "sources", title: "Nguồn khách → Nguồn lead", hint: "Thêm nguồn mới ở Settings → Nguồn lead nếu thiếu", empty: "— Chưa gán —" },
  { key: "owners", title: "Người thực hiện → Thành viên", hint: "Người phụ trách + người mang lead về của deal", empty: "— Chưa gán —" },
];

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
    setBusy("Đang đọc file…");
    setPreview(null); setResult(null);
    try {
      const rows = await readCustomerFile(tCustomerExcelClient, file);
      setFileName(file.name); setTable(rows);
      setBusy("Đang kiểm tra dữ liệu…");
      const p = await previewDealImport(spaceId, rows);
      setPreview(p);
      setMapping(p.suggested);
      if (!p.canUpdate) setMode("skip");
      setTab(p.rows.some((r) => r.errors.length) ? "error" : "create");
    } catch (err) {
      toast.error(actionErrorMessage(err, err instanceof Error ? err.message : "Không đọc được file"));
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
    return GROUPS.map((g) => ({ ...g, values: preview.distinct[g.key], options: opts[g.key] })).filter((g) => g.values.length > 0);
  }, [preview]);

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
    setBusy(`Đang import ${counts.create + counts.update} deal…`);
    try {
      const r = await commitDealImport(spaceId, table, mapping, mode);
      setResult(r);
      router.refresh();
      toast.success(`Đã import: ${r.created} deal mới, ${r.updated} cập nhật`);
    } catch (err) {
      toast.error(actionErrorMessage(err, "Import không thành công"));
    } finally {
      setBusy(null);
    }
  }

  const canCommit = !!preview && !preview.fileError && counts.create + counts.update > 0 && !busy;

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/30 p-4" onClick={busy ? undefined : onClose}>
      <div role="dialog" aria-modal aria-label="Import deal" className="flex max-h-[92vh] w-full max-w-4xl flex-col rounded-lg bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-[16px] font-bold text-slate-900">Import deal (Sale Funnel)</h2>
            <p className="text-[12px] text-slate-500">Nhận file export Jira CRM hoặc file mẫu. Import lại cùng file sẽ cập nhật deal theo mã Jira, không tạo trùng.</p>
          </div>
          <button type="button" disabled={!!busy} onClick={onClose} aria-label="Đóng" className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30">✕</button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {result ? (
            <div className="space-y-4">
              <p className="text-[13px] font-semibold text-slate-800">Bước 3. Kết quả import</p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {([["Deal mới", result.created, "text-green-700"], ["Cập nhật", result.updated, "text-blue-700"], ["Bỏ qua", result.skipped, "text-amber-700"], ["Lỗi", result.failed, "text-red-700"], ["Khách mới", result.customersCreated, "text-slate-800"]] as const).map(([l, v, c]) => (
                  <div key={l} className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
                    <div className="text-[11px] font-medium uppercase text-slate-500">{l}</div>
                    <div className={`mt-0.5 text-[20px] font-bold tabular-nums ${c}`}>{v}</div>
                  </div>
                ))}
              </div>
              {result.problems.length > 0 && table && (
                <button type="button" onClick={() => downloadImportErrors(table, result.problems)} className="text-[13px] font-medium text-blue-600 hover:underline">
                  Tải file các dòng bỏ qua / lỗi ({result.problems.length})
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-[13px] text-slate-600">
                <span className="font-semibold text-slate-800">Bước 1.</span>
                <span>Chọn file .xlsx export từ Jira (Sale Funnels) hoặc</span>
                <button type="button" onClick={downloadTemplate} className="font-medium text-blue-600 hover:underline">tải file mẫu</button>
              </div>
              <div onClick={() => !busy && inputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void pick(e.dataTransfer.files[0]); }}
                className="cursor-pointer rounded-lg border-2 border-dashed border-slate-200 px-4 py-5 text-center text-[13px] hover:bg-slate-50">
                <input ref={inputRef} type="file" accept=".xlsx" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
                {busy && !preview ? <span className="text-slate-500">{busy}</span> : fileName
                  ? <span><b className="text-slate-800">{fileName}</b> <span className="text-slate-500">· bấm để chọn file khác</span></span>
                  : <span className="text-slate-500">Kéo thả file vào đây hoặc <b className="text-blue-600">chọn file</b></span>}
              </div>

              {preview?.fileError && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">{preview.fileError}</p>}

              {preview && !preview.fileError && mapping && (
                <>
                  <div className="space-y-3">
                    <p className="text-[13px]"><span className="font-semibold text-slate-800">Bước 2.</span> <span className="text-slate-600">Ghép giá trị trong file với dữ liệu QMS (đã gợi ý sẵn, sửa nếu cần).</span></p>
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
                      <p className="text-[12px] text-amber-700">{unmappedStatuses} trạng thái chưa ghép stage — các deal đó sẽ không nằm ở cột nào trên Pipeline (tính là Lead).</p>
                    )}
                    {preview.ignoredHeaders.length > 0 && (
                      <p className="text-[11px] text-slate-500">Cột không dùng: {preview.ignoredHeaders.join(", ")}</p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-3 text-[13px]">
                      <span className="text-slate-600">{preview.rows.length} dòng.</span>
                      {preview.rows.some((r) => r.exists) && (
                        <label className="flex items-center gap-2 text-slate-700">
                          Deal đã có (cùng mã):
                          <CustomSelect size="sm" value={mode} onChange={(v) => setMode(v === "update" ? "update" : "skip")}
                            options={[
                              // Không có quyền sửa deal → chỉ "Bỏ qua".
                              ...(preview.canUpdate ? [{ value: "update", label: "Cập nhật theo file" }] : []),
                              { value: "skip", label: "Bỏ qua" },
                            ]} />
                        </label>
                      )}
                    </div>
                    <div className="flex gap-1 border-b border-slate-200" role="tablist">
                      {([["create", "Tạo mới"], ["update", "Cập nhật"], ["skip", "Bỏ qua"], ["error", "Lỗi"]] as const).map(([k, l]) => (
                        <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                          className={`-mb-px border-b-2 px-3 py-1.5 text-[12px] font-semibold ${tab === k ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-700"}`}>
                          {l} ({counts[k]})
                        </button>
                      ))}
                    </div>
                    <div className="max-h-[260px] overflow-auto rounded-md border border-slate-200">
                      <table className="w-full text-[12px]">
                        <thead className="sticky top-0 bg-slate-50 text-left text-[11px] uppercase text-slate-500">
                          <tr><th className="px-2 py-1.5">Dòng</th><th className="px-2 py-1.5">Mã</th><th className="px-2 py-1.5">Deal</th><th className="px-2 py-1.5">Khách</th><th className="px-2 py-1.5">Trạng thái</th><th className="px-2 py-1.5 text-right">Doanh thu</th><th className="px-2 py-1.5 text-right">GP</th></tr>
                        </thead>
                        <tbody>
                          {visible.length === 0 ? (
                            <tr><td colSpan={7} className="px-2 py-6 text-center text-slate-400">Không có dòng nào.</td></tr>
                          ) : visible.slice(0, PREVIEW_LIMIT).map((r) => (
                            <tr key={r.rowNumber} className="border-t border-slate-100 align-top">
                              <td className="px-2 py-1.5 font-mono text-slate-500">{r.rowNumber}</td>
                              <td className="px-2 py-1.5 font-mono text-slate-500">{r.key ?? "—"}</td>
                              <td className="px-2 py-1.5 text-slate-800">
                                {r.title || "—"}
                                {(r.errors.length > 0 || r.skip) && <span className={`block text-[11px] ${r.errors.length ? "text-red-700" : "text-amber-700"}`}>{r.errors.join("; ") || r.skip}</span>}
                                {lockedInUpdate(r) && <span className="block text-[11px] text-red-700">{LOCKED_DEAL_HINT}</span>}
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
                    {visible.length > PREVIEW_LIMIT && <p className="text-[11px] text-slate-400">Hiện {PREVIEW_LIMIT} / {visible.length} dòng.</p>}
                  </div>
                </>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-100 px-6 py-4">
          {result ? (
            <button type="button" onClick={onClose} className="rounded-md bg-blue-600 px-5 py-2 text-[13px] font-semibold text-white hover:bg-blue-700">Xong</button>
          ) : (
            <>
              {preview && !preview.fileError && (
                <span className="mr-auto text-[12px] text-slate-500">Sẽ tạo {counts.create} · cập nhật {counts.update} · bỏ qua {counts.skip} · lỗi {counts.error}</span>
              )}
              <button type="button" disabled={!!busy} onClick={onClose} className="rounded-md px-4 py-2 text-[13px] font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50">Huỷ</button>
              <button type="button" disabled={!canCommit} onClick={commit} className="rounded-md bg-blue-600 px-5 py-2 text-[13px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
                {busy && preview ? busy : "Xác nhận Import"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
