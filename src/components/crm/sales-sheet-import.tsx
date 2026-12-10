"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { confirmSalesSheetImport, previewSalesSheetImport, type ReferenceBatchListItem } from "@/actions/crm-sales-sheet-import";
import type { ReferencePreview } from "@/lib/import/sales-reference";
import {
  ENTRY_STATUS_LABEL,
  reconcileSheets,
  REFERENCE_SHEET_NAME,
  rowNumbersText,
  salesSheetBatchHref,
  vnDateTimeText,
  type EntryStatus,
  type ReferenceBatchView,
  type ReferenceEntry,
} from "@/lib/import/sales-reference-view";
import { downloadXlsx } from "@/components/crm/customer-excel-client";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";

// Nhập khách từ SALES Sheet (OGS-91): chọn file → bảng xem trước (không ghi gì) → Xác nhận nhập → bảng đối soát của lô.
// Chỉ Admin hệ thống (trang + mọi action kiểm ở máy chủ). Xác nhận gửi lại CHÍNH file đã chọn — máy chủ đọc lại và tính lại.

const STATUS_STYLE: Record<EntryStatus, string> = {
  NEW: "bg-green-50 text-green-700",
  IMPORTED: "bg-green-50 text-green-700",
  ALREADY: "bg-slate-100 text-slate-600",
  CONFLICT: "bg-red-50 text-red-700",
};

type Filter = "all" | "created" | "ALREADY" | "CONFLICT" | "warn";

const BTN = "flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-[12px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const BTN_PRIMARY = "flex h-8 items-center gap-1.5 rounded-md bg-blue-600 px-3 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50";

function Stat({ label, value, tone }: { label: string; value: number; tone?: "green" | "red" | "slate" | "amber" }) {
  const color = tone === "green" ? "text-green-700" : tone === "red" ? "text-red-700" : tone === "amber" ? "text-amber-700" : "text-slate-900";
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className={`text-[18px] font-semibold tabular-nums ${color}`}>{value}</div>
    </div>
  );
}

/** Bảng khách nguồn — xem trước (Mã nguồn · Tên · Số dòng gộp · Trạng thái · Lý do / cảnh báo) hoặc đối soát (thêm Mã OS). */
function EntryTable({ entries, reconcile }: { entries: readonly ReferenceEntry[]; reconcile: boolean }) {
  const [filter, setFilter] = useState<Filter>("all");
  const counts = useMemo(() => ({
    all: entries.length,
    created: entries.filter((e) => e.status === "NEW" || e.status === "IMPORTED").length,
    ALREADY: entries.filter((e) => e.status === "ALREADY").length,
    CONFLICT: entries.filter((e) => e.status === "CONFLICT").length,
    warn: entries.filter((e) => e.warnings.length > 0).length,
  }), [entries]);
  const shown = entries.filter((e) =>
    filter === "all" ? true
      : filter === "created" ? e.status === "NEW" || e.status === "IMPORTED"
      : filter === "warn" ? e.warnings.length > 0
      : e.status === filter);
  const tabs: { key: Filter; label: string }[] = [
    { key: "all", label: "Tất cả" },
    { key: "created", label: reconcile ? "Đã nhập" : "Tạo mới" },
    { key: "ALREADY", label: "Đã có, bỏ qua" },
    { key: "CONFLICT", label: "Xung đột" },
    { key: "warn", label: "Có cảnh báo" },
  ];

  return (
    <div className="space-y-2">
      <div role="tablist" aria-label="Lọc theo kết quả" className="flex flex-wrap gap-1.5">
        {tabs.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={filter === t.key} onClick={() => setFilter(t.key)}
            className={`h-7 rounded-full border px-3 text-[12px] font-medium ${filter === t.key ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>
            {t.label} ({counts[t.key]})
          </button>
        ))}
      </div>
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-[12px]">
          <thead className="bg-slate-50 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2">{reconcile ? "Mã nguồn ↔ Mã OS" : "Mã nguồn"}</th>
              <th className="px-3 py-2">Tên</th>
              <th className="px-3 py-2 text-right">Số dòng gộp</th>
              <th className="px-3 py-2">{reconcile ? "Kết quả" : "Trạng thái"}</th>
              <th className="px-3 py-2">Lý do / cảnh báo</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-500">Không có khách nào ở mục này</td></tr>
            )}
            {shown.map((e, i) => (
              <tr key={`${e.sourceCode}-${e.rowNumbers[0]}-${i}`} className="border-t border-slate-100 align-top">
                <td className="whitespace-nowrap px-3 py-2 font-mono text-[12px]">
                  {e.sourceCode || <span className="font-sans text-slate-400">(trống)</span>}
                  {reconcile && <><span className="mx-1 text-slate-400">↔</span>{e.osCode ?? <span className="font-sans text-slate-400">—</span>}</>}
                </td>
                <td className="px-3 py-2 text-slate-900">{e.name || <span className="text-slate-400">(trống)</span>}</td>
                <td className="px-3 py-2 text-right tabular-nums" title={`Dòng trên Sheet: ${rowNumbersText(e.rowNumbers)}`}>{e.rowNumbers.length}</td>
                <td className="whitespace-nowrap px-3 py-2">
                  <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${STATUS_STYLE[e.status]}`}>{ENTRY_STATUS_LABEL[e.status]}</span>
                </td>
                <td className="px-3 py-2">
                  <ul className="space-y-0.5">
                    {e.reasons.map((r, k) => <li key={`r${k}`} className={e.status === "CONFLICT" ? "text-red-700" : "text-slate-600"}>{r}</li>)}
                    {e.warnings.map((w, k) => <li key={`w${k}`} className="text-amber-700">⚠ {w}</li>)}
                  </ul>
                  <div className="mt-0.5 text-[11px] text-slate-400">Dòng {rowNumbersText(e.rowNumbers)}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Màn nhập: chọn file → xem trước → Xác nhận nhập; dưới cùng là các lô đã nhập. */
export function SalesSheetImportScreen({ spaceId, batches }: { spaceId: string; batches: ReferenceBatchListItem[] }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ReferencePreview | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [askConfirm, setAskConfirm] = useState(false);
  const [saving, setSaving] = useState(false);

  async function pick(f: File | undefined) {
    if (!f) return;
    setFile(f);
    setPreview(null);
    setFileError(null);
    setReading(true);
    try {
      const fd = new FormData();
      fd.set("file", f);
      setPreview(await previewSalesSheetImport(spaceId, fd));
    } catch (err) {
      setFileError(actionErrorMessage(err, "Không đọc được file"));
    } finally {
      setReading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function confirm() {
    if (!file) return;
    setSaving(true);
    try {
      const fd = new FormData();
      fd.set("file", file);
      const batch = await confirmSalesSheetImport(spaceId, fd);
      toast.success(`Đã nhập ${batch.totals.created} khách — lô ${batch.code}`);
      setAskConfirm(false);
      router.push(salesSheetBatchHref(spaceId, batch.code));
    } catch (err) {
      toast.error(actionErrorMessage(err, "Nhập không thành công — chưa ghi gì"));
      setAskConfirm(false);
    } finally {
      setSaving(false);
    }
  }

  const t = preview?.totals;
  const canConfirm = !!t && t.created > 0 && !reading && !saving;

  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="text-[14px] font-semibold text-slate-900">1. Chọn file SALES Sheet</h2>
        <p className="mt-1 text-[12px] leading-relaxed text-slate-600">
          Tải SALES Sheet về dạng Excel (.xlsx). Máy chủ đọc tab “{REFERENCE_SHEET_NAME}”, gom các dòng dự án theo Customer_ID thành 1 khách.
          Customer_ID trở thành Mã KH chính thức. Bước xem trước chưa ghi gì.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input ref={inputRef} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden"
            onChange={(e) => pick(e.target.files?.[0])} />
          <button type="button" className={BTN} disabled={reading || saving} onClick={() => inputRef.current?.click()}>
            {file ? "Chọn file khác" : "Chọn file .xlsx"}
          </button>
          {file && <span className="text-[12px] text-slate-600">{file.name}</span>}
          {reading && <span role="status" className="text-[12px] text-slate-500">Đang đọc file…</span>}
        </div>
        {fileError && (
          <div role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700">
            <div className="font-semibold">File chưa dùng được</div>
            <div>{fileError}</div>
          </div>
        )}
      </section>

      {preview && t && (
        <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="text-[14px] font-semibold text-slate-900">2. Xem trước</h2>
              <p className="mt-1 text-[12px] text-slate-600">Chỉ khách “Tạo mới” được ghi. Khách “Đã có” và “Xung đột” không bị sửa.</p>
            </div>
            <button type="button" className={BTN_PRIMARY} disabled={!canConfirm} onClick={() => setAskConfirm(true)}
              title={t.created === 0 ? "Không có khách nào “Tạo mới”" : undefined}>
              Xác nhận nhập{t.created > 0 ? ` (${t.created} khách)` : ""}
            </button>
          </div>
          {t.rows === 0 ? (
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-6 text-center text-[12px] text-slate-600">
              Tab “{REFERENCE_SHEET_NAME}” không có dòng dữ liệu nào.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                <Stat label="Số dòng đọc" value={t.rows} />
                <Stat label="Số khách" value={t.customers} />
                <Stat label="Tạo mới" value={t.created} tone="green" />
                <Stat label="Đã có, bỏ qua" value={t.already} tone="slate" />
                <Stat label="Xung đột" value={t.conflict} tone="red" />
              </div>
              {t.created === 0 && (
                <p className="rounded-md bg-amber-50 px-3 py-2 text-[12px] text-amber-800">Không có khách nào “Tạo mới” — nút Xác nhận nhập đang tắt.</p>
              )}
              {preview.sourcesToAdd.length > 0 && (
                <p className="text-[12px] text-slate-600">
                  Khi xác nhận, Nguồn lead sẽ thêm: {preview.sourcesToAdd.map((s) => `“${s}”`).join(", ")}.
                </p>
              )}
              <EntryTable entries={preview.entries} reconcile={false} />
            </>
          )}
        </section>
      )}

      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="text-[14px] font-semibold text-slate-900">Các lô đã nhập</h2>
        {batches.length === 0 ? (
          <p className="mt-2 text-[12px] text-slate-500">Chưa có lô nào.</p>
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead className="text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="py-1.5 pr-3">Mã lô</th><th className="py-1.5 pr-3">Thời gian</th><th className="py-1.5 pr-3">Người nhập</th>
                  <th className="py-1.5 pr-3">File</th><th className="py-1.5 pr-3 text-right">Đã nhập / Bỏ qua / Xung đột</th><th />
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.code} className="border-t border-slate-100">
                    <td className="py-1.5 pr-3 font-mono">{b.code}</td>
                    <td className="py-1.5 pr-3">{vnDateTimeText(b.finishedAt)}</td>
                    <td className="py-1.5 pr-3">{b.createdBy}</td>
                    <td className="py-1.5 pr-3 text-slate-600">{b.fileName}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{b.totals.created} / {b.totals.already} / {b.totals.conflict}</td>
                    <td className="py-1.5 text-right"><Link href={salesSheetBatchHref(spaceId, b.code)} className="font-medium text-blue-700 hover:underline">Xem đối soát</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={askConfirm}
        title={`Nhập ${t?.created ?? 0} khách vào CRM?`}
        description="Máy chủ đọc lại file và kiểm lại toàn bộ trước khi ghi. Chỉ khách “Tạo mới” được ghi, giữ đúng Customer_ID làm Mã KH. Không có nút hoàn tác trên màn."
        confirmLabel="Xác nhận nhập"
        cancelLabel="Huỷ"
        busy={saving}
        busyLabel="Đang nhập…"
        onConfirm={confirm}
        onCancel={() => setAskConfirm(false)}
      />
    </div>
  );
}

/** Bảng đối soát của 1 lô + Tải Excel. */
export function SalesSheetReconcile({ batch }: { batch: ReferenceBatchView }) {
  const [downloading, setDownloading] = useState(false);
  const t = batch.totals;

  async function download() {
    setDownloading(true);
    try {
      await downloadXlsx(`${batch.code}.xlsx`, reconcileSheets(batch));
    } catch {
      toast.error("Không tải được file Excel");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[14px] font-semibold text-slate-900">Đối soát lô <span className="font-mono">{batch.code}</span></h2>
          <p className="mt-1 text-[12px] text-slate-600">
            {vnDateTimeText(batch.finishedAt ?? batch.startedAt)} · {batch.createdBy} · {batch.fileName}
            {batch.addedLeadSources.length > 0 && <> · Đã thêm Nguồn lead: {batch.addedLeadSources.join(", ")}</>}
          </p>
        </div>
        <button type="button" className={BTN} onClick={download} disabled={downloading}>{downloading ? "Đang tải…" : "Tải Excel"}</button>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Số dòng đọc" value={t.rows} />
        <Stat label="Đã nhập" value={t.created} tone="green" />
        <Stat label="Bỏ qua (đã có)" value={t.already} tone="slate" />
        <Stat label="Xung đột" value={t.conflict} tone="red" />
      </div>
      <EntryTable entries={batch.entries} reconcile />
    </section>
  );
}
