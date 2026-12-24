"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileUp, Upload } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { OS_ACTION_CLASS, OsTable, StatusChip, type OsColumn, type StatusTone } from "@/components/os/os-ui";
import { BTN_GHOST, FinModal } from "@/components/finance/finance-ui";
import { actionErrorMessage } from "@/lib/action-error";
import { confirmBankImport, previewBankImport, type BankImportPreview } from "@/actions/finance-bank-import";
import { BANK_IMPORT_LABELS, SHEET05_COLUMNS, SHEET05_MAX_ROWS, type BankImportLabel, type BankImportPreviewRow } from "@/lib/finance/bank-sheet05-model";
import { cn } from "@/lib/utils";

// OGS-250 — nút "Nhập sao kê Excel" (tab Giao dịch ngân hàng; chỉ người có finance.manage) + hộp xem trước như Nhập Excel hóa đơn (OGS-249):
// chọn file theo cột sheet "05 Bank Transactions" → máy chủ đối chiếu → mỗi dòng 1 nhãn Mới / Trùng / Lỗi (đếm + lọc theo nhãn, liệt kê lỗi
// theo dòng) → "Xác nhận" chỉ lưu dòng Mới; có dòng Lỗi thì không lưu dòng nào. Máy chủ kiểm quyền + đọc lại file khi xác nhận.

const LABEL_TONE: Record<BankImportLabel, StatusTone> = { NEW: "blue", DUP: "gray", ERROR: "red" };
const MAX_MB = 4;

type Preview = Extract<BankImportPreview, { ok: true }>;

export function BankImportButton() {
  const t = useTranslations("components.finance.bankImport");
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cn(BTN_GHOST, "h-8 px-3 text-[12px]")}>
        <Upload size={13} aria-hidden /> {t("nutNhap")}
      </button>
      {open && <BankImportDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function BankImportDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations("components.finance.bankImport");
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"read" | "save" | null>(null);
  const [filter, setFilter] = useState<"" | BankImportLabel>("");

  const fileError = (code: string) => (code === "tooManyRows" ? t("err.tooManyRows", { max: SHEET05_MAX_ROWS }) : code === "tooBig" ? t("err.tooBig", { max: MAX_MB }) : t(`err.${code}`));

  async function read(f: File) {
    setBusy("read");
    setError(null);
    setPreview(null);
    setFilter("");
    try {
      const fd = new FormData();
      fd.set("file", f);
      const r = await previewBankImport(fd);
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
      fd.set("newKeys", JSON.stringify(preview.newKeys));
      const r = await confirmBankImport(fd);
      if (r.ok) {
        toast.success(t("ketQua", { created: r.created, duplicate: r.duplicate }));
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
      toast.error(actionErrorMessage(err, t("err.khongLuuDuoc")));
    } finally {
      setBusy(null);
    }
  }

  const rows = preview ? preview.rows.filter((r) => !filter || r.label === filter) : [];
  const labelText = (l: BankImportLabel) => t(`label.${l}`);
  const columns: OsColumn<BankImportPreviewRow>[] = [
    { key: "line", header: t("cot.dong"), className: "w-14 text-right tabular-nums", mobile: "meta", cell: (r) => r.line },
    { key: "id", header: SHEET05_COLUMNS[0], mobile: "title", cell: (r) => <span className="font-semibold">{r.bankTxnId || t("tuCap")}</span> },
    { key: "label", header: t("cot.nhan"), mobile: "status", cell: (r) => <StatusChip label={labelText(r.label)} tone={LABEL_TONE[r.label]} /> },
    {
      key: "detail",
      header: t("cot.chiTiet"),
      mobile: "meta",
      cell: (r) => (
        <ul className="space-y-0.5 text-[12px]">
          {r.label === "NEW" && <li>{t("seTao")}</li>}
          {r.dup && <li className="text-slate-700">{t(r.dup.by === "id" ? "trungMa" : "trungKey", { code: r.dup.code })}</li>}
          {r.issues.map((i, k) => (
            <li key={`i${k}`} className="text-red-700">
              {t(`issue.${i.code}`, { col: i.col, value: i.value ?? "" })}
            </li>
          ))}
          {r.diffs.map((d, k) => (
            <li key={`d${k}`} className="text-amber-800">
              {t("lech", { col: d.col, file: d.file || t("trong"), os: d.os || t("trong") })}
            </li>
          ))}
        </ul>
      ),
    },
  ];
  const newCount = preview?.newKeys.length ?? 0;
  const hasErrors = (preview?.counts.ERROR ?? 0) > 0;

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
            <span className={cn("mr-auto text-[12px]", hasErrors ? "font-medium text-red-700" : "text-slate-600")}>
              {hasErrors ? t("coLoiKhongLuu") : newCount > 0 ? t("seLuuSo", { count: newCount }) : t("khongCoDongMoi")}
            </span>
          )}
          <button type="button" onClick={onClose} disabled={busy === "save"} className={BTN_GHOST}>
            {t("huy")}
          </button>
          <button type="button" onClick={confirm} disabled={!preview || newCount === 0 || hasErrors || busy !== null} className={OS_ACTION_CLASS}>
            {busy === "save" ? t("dangLuu") : t("xacNhan")}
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
              {t("dem", { new: preview.counts.NEW, dup: preview.counts.DUP, error: preview.counts.ERROR })}
            </p>
            <div className="ml-auto">
              <CustomSelect
                variant="filter"
                label={t("loc")}
                allValue=""
                value={filter}
                onChange={(v) => setFilter(v as "" | BankImportLabel)}
                options={[{ value: "", label: t("tatCa") }, ...BANK_IMPORT_LABELS.map((l) => ({ value: l, label: `${labelText(l)} (${preview.counts[l]})` }))]}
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
