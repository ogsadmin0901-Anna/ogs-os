"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileUp, Upload } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { OS_ACTION_CLASS, OsTable, StatusChip, type OsColumn, type StatusTone } from "@/components/os/os-ui";
import { BTN_GHOST, FinModal, useFinFmt } from "@/components/finance/finance-ui";
import { actionErrorMessage } from "@/lib/action-error";
import { confirmInvoiceImport, previewInvoiceImport, type InvoiceImportPreview } from "@/actions/finance-invoice-import";
import { IMPORT_LABELS, SHEET03_COLUMNS, SHEET03_MAX_ROWS, type ImportLabel, type ImportPreviewRow, type ImportWarning } from "@/lib/finance/invoice-sheet03-model";
import { useFinValueLabels } from "@/components/finance/fin-labels";
import { cn } from "@/lib/utils";

// OGS-249 — nút "Nhập Excel" (cạnh Xuất Excel, tab Doanh thu & Hóa đơn > Hóa đơn; chỉ người được Nhập Thu) + hộp xem trước:
// chọn file sheet "03 Revenue & Invoice" → máy chủ đối chiếu → mỗi dòng 1 nhãn Mới / Cảnh báo / Khớp / Lệch / Lỗi (dòng đếm + lọc theo
// nhãn) → "Xác nhận" chỉ tạo dòng Mới + Cảnh báo (OGS-412), "Hủy" đóng không ghi gì. Máy chủ kiểm quyền + đọc lại file khi xác nhận.
// OGS-439: dòng có cảnh báo luôn có chip "Cảnh báo" (dòng đã có: cạnh chip Khớp / Lệch) + câu cụ thể; dòng sẽ tạo lần thu / cập nhật số tiền
// ghi rõ việc sẽ làm. Xác nhận bật khi có hóa đơn mới, lần thu hoặc số tiền cần cập nhật.

const LABEL_TONE: Record<ImportLabel, StatusTone> = { NEW: "blue", WARN: "yellow", MATCH: "green", DIFF: "yellow", ERROR: "red" };
const MAX_MB = 4;

type Preview = Extract<InvoiceImportPreview, { ok: true }>;

export function InvoiceImportButton() {
  const t = useTranslations("components.finance.invoiceImport");
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cn(BTN_GHOST, "h-8 px-3 text-[12px]")}>
        <Upload size={13} aria-hidden /> {t("nutNhapExcel")}
      </button>
      {open && <InvoiceImportDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function InvoiceImportDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations("components.finance.invoiceImport");
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"read" | "save" | null>(null);
  const [filter, setFilter] = useState<"" | ImportLabel>("");
  const labels = useFinValueLabels();
  const f = useFinFmt();

  const fileError = (code: string) => (code === "tooManyRows" ? t("err.tooManyRows", { max: SHEET03_MAX_ROWS }) : code === "tooBig" ? t("err.tooBig", { max: MAX_MB }) : t(`err.${code}`));

  async function read(f: File) {
    setBusy("read");
    setError(null);
    setPreview(null);
    setFilter("");
    try {
      const fd = new FormData();
      fd.set("file", f);
      const r = await previewInvoiceImport(fd);
      if (r.ok) setPreview(r);
      else setError(fileError(r.error));
    } catch (err) {
      setError(actionErrorMessage(err, t("err.khongDocDuoc")));
    } finally {
      setBusy(null);
    }
  }

  async function confirm() {
    if (!file || !preview) return;
    setBusy("save");
    try {
      const fd = new FormData();
      fd.set("file", file);
      fd.set("fileHash", preview.fileHash);
      fd.set("signature", preview.signature);
      const r = await confirmInvoiceImport(fd);
      if (r.ok) {
        toast.success(t("ketQua", { created: r.created, warn: r.warn, diff: r.diff, error: r.error, collections: r.collections, updates: r.updates }));
        router.refresh();
        onClose();
        return;
      }
      if (r.error === "changed") {
        toast.error(t("err.changed"));
        setBusy(null);
        await read(file);
        return;
      }
      setError(fileError(r.error));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("err.khongTaoDuoc")));
    } finally {
      setBusy(null);
    }
  }

  const rows = preview ? preview.rows.filter((r) => !filter || r.label === filter) : [];
  const labelText = (l: ImportLabel) => t(`label.${l}`);
  // OGS-439: cảnh báo có cặp số tiền → định dạng VND ({old} → {new}).
  const warnText = (w: ImportWarning) =>
    t(`warn.${w.code}`, { col: w.col, value: w.value ?? "", old: w.amounts ? f.vnd(w.amounts[0]) : "", new: w.amounts ? f.vnd(w.amounts[1]) : "" });
  const columns: OsColumn<ImportPreviewRow>[] = [
    { key: "line", header: t("cot.dong"), className: "w-14 text-right tabular-nums", mobile: "meta", cell: (r) => r.line },
    { key: "id", header: SHEET03_COLUMNS[0], mobile: "title", cell: (r) => <span className="font-semibold">{r.invoiceId || "—"}</span> },
    {
      key: "label",
      header: t("cot.nhan"),
      mobile: "status",
      cell: (r) => (
        <span className="inline-flex flex-wrap gap-1">
          <StatusChip label={labelText(r.label)} tone={LABEL_TONE[r.label]} />
          {(r.label === "MATCH" || r.label === "DIFF") && r.warnings.length > 0 && <StatusChip label={labelText("WARN")} tone="yellow" />}
        </span>
      ),
    },
    {
      // OGS-432: chữ gốc của file cạnh loại Ogs OS nhận ("Dịch vụ Tháng 11" → Dịch vụ).
      key: "revenueType",
      header: t("cot.loai"),
      mobile: "meta",
      cell: (r) =>
        r.revenueTypeRaw ? (
          <span className="text-[12px]">
            <span className="text-slate-600">{r.revenueTypeRaw}</span>
            {" → "}
            {r.revenueType ? <span className="font-medium text-slate-900">{labels.revenueType(r.revenueType)}</span> : <span className="font-medium text-red-700">{t("loaiKhongNhan")}</span>}
          </span>
        ) : (
          "—"
        ),
    },
    {
      key: "detail",
      header: t("cot.chiTiet"),
      mobile: "meta",
      cell: (r) =>
        r.issues.length === 0 && r.diffs.length === 0 && r.warnings.length === 0 && !r.collection && !r.amountUpdate ? (
          r.label === "NEW" ? t("seTao") : "—"
        ) : (
          <ul className="space-y-0.5 text-[12px]">
            {r.issues.map((i, k) => (
              <li key={`i${k}`} className="text-red-700">
                {t(`issue.${i.code}`, { col: i.col, value: i.value ?? "" })}
              </li>
            ))}
            {r.warnings.map((w, k) => (
              <li key={`w${k}`} className="text-amber-700">
                {warnText(w)}
              </li>
            ))}
            {r.label === "WARN" && <li className="text-slate-600">{t("seTaoCanhBao")}</li>}
            {r.collection && (
              <li className="text-slate-700">
                {r.collection.bankCode
                  ? t("seTaoLanThuNoi", { amount: f.vnd(r.collection.amount), date: f.ymd(r.collection.date), bank: r.collection.bankCode })
                  : t("seTaoLanThu", { amount: f.vnd(r.collection.amount), date: f.ymd(r.collection.date) })}
              </li>
            )}
            {r.diffs.map((d, k) => (
              <li key={`d${k}`} className="text-amber-800">
                {t("lech", { col: d.col, file: d.file || t("trong"), os: d.os || t("trong") })}
              </li>
            ))}
          </ul>
        ),
    },
  ];
  const newCount = preview?.newCodes.length ?? 0;
  const actionCount = newCount + (preview?.counts.collections ?? 0) + (preview?.counts.updates ?? 0);

  return (
    <FinModal
      open
      title={t("tieuDe")}
      onClose={onClose}
      busy={busy === "save"}
      width={960}
      footer={
        <>
          {preview && (
            <span className="mr-auto text-[12px] text-slate-600">
              {actionCount > 0 ? t("seGhiSo", { count: newCount, warn: preview.counts.WARN, collections: preview.counts.collections, updates: preview.counts.updates }) : t("khongCoDongMoi")}
            </span>
          )}
          <button type="button" onClick={onClose} disabled={busy === "save"} className={BTN_GHOST}>
            {t("huy")}
          </button>
          <button type="button" onClick={confirm} disabled={!preview || actionCount === 0 || busy !== null} className={OS_ACTION_CLASS}>
            {busy === "save" ? t("dangTao") : t("xacNhan")}
          </button>
        </>
      }
    >
      <p className="mb-3 text-[12px] text-slate-600">{t("goiY")}</p>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          aria-label={t("chonFile")}
          onChange={(e) => {
            const f = e.target.files?.[0] ?? null;
            e.target.value = "";
            if (!f) return;
            setFile(f);
            void read(f);
          }}
        />
        <button type="button" onClick={() => inputRef.current?.click()} disabled={busy !== null} className={BTN_GHOST}>
          <FileUp size={13} aria-hidden /> {file ? t("chonFileKhac") : t("chonFile")}
        </button>
        {file && <span className="truncate text-[12px] text-slate-600">{file.name}</span>}
        {busy === "read" && <span className="text-[12px] text-slate-500">{t("dangDoc")}</span>}
      </div>
      {error && (
        <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[12px] font-medium text-red-700">
          {error}
        </p>
      )}
      {preview && (
        <>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <p className="text-[12px] font-medium text-slate-700" aria-live="polite">
              {t("dem", { new: preview.counts.NEW, warn: preview.counts.WARN, match: preview.counts.MATCH, diff: preview.counts.DIFF, error: preview.counts.ERROR })}
              {preview.counts.newWithDiff > 0 && <span className="text-amber-800">{` · ${t("moiCoLech", { count: preview.counts.newWithDiff })}`}</span>}
              {preview.counts.existingWithWarning > 0 && <span className="text-amber-700">{` · ${t("daCoCanhBao", { count: preview.counts.existingWithWarning })}`}</span>}
            </p>
            <div className="ml-auto">
              <CustomSelect
                variant="filter"
                label={t("loc")}
                allValue=""
                value={filter}
                onChange={(v) => setFilter(v as "" | ImportLabel)}
                options={[{ value: "", label: t("tatCa") }, ...IMPORT_LABELS.map((l) => ({ value: l, label: `${labelText(l)} (${preview.counts[l]})` }))]}
                aria-label={t("loc")}
              />
            </div>
          </div>
          <OsTable
            columns={columns}
            rows={rows}
            rowKey={(r) => String(r.line)}
            empty={<p className="py-6 text-center text-[13px] text-slate-600">{preview.rows.length === 0 ? t("fileTrong") : t("khongCoKetQua")}</p>}
          />
        </>
      )}
    </FinModal>
  );
}
