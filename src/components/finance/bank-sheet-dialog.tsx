"use client";

import { useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, FileSpreadsheet, FileUp } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { OS_ACTION_CLASS, OsTable, type OsColumn } from "@/components/os/os-ui";
import { BTN_GHOST, FinModal } from "@/components/finance/finance-ui";
import { actionErrorMessage } from "@/lib/action-error";
import { confirmBankSheetImport, previewBankSheetImport, type BankSheetPreview } from "@/actions/finance-bank-sheet";
import { FO_TABLES, type FoDiffRow, type FoErrorRow, type FoTable } from "@/lib/finance/bank-fo-sheet-model";
import { SHEET05_MAX_ROWS } from "@/lib/finance/bank-sheet05-model";
import { monthsEndingAt } from "@/lib/finance/finance-filter-model";
import { COMPANY_START_MONTH } from "@/lib/company-start";
import { cn } from "@/lib/utils";

// OGS-395 — 2 nút ở đầu tab Giao dịch NH + tab Đối soát (chỉ người có quyền riêng finance.bank.sheet: CEO, Finance — máy chủ kiểm lại):
//  - "Nhập từ Sheet": chọn file .xlsx tải từ FO → máy chủ đọc sheet 05 + bảng A, bảng B sheet 06, đối chiếu → hộp kết quả: số dòng mới mỗi
//    bảng, bảng dòng lệch (khoá, cột, số OS, số sheet, ô chọn — dòng bị chặn có lý do, không chọn được), danh sách lỗi. Bấm Lưu = thêm dòng
//    mới + cập nhật dòng đã chọn; có lỗi thì không lưu gì.
//  - "Xuất Excel (FO)": chọn Kỳ (tháng) hoặc Toàn bộ → tải file 2 sheet giữ công thức (GET /api/finance/bank-sheet-export).
// Tên cột giữ nguyên như sheet (không dịch).

const MAX_MB = 4;

type Preview = Extract<BankSheetPreview, { ok: true }>;

export function BankSheetImportButton() {
  const t = useTranslations("components.finance.bankSheet");
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cn(BTN_GHOST, "h-8 px-3 text-[12px]")}>
        <FileSpreadsheet size={13} aria-hidden /> {t("nutNhap")}
      </button>
      {open && <BankSheetImportDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function BankSheetImportDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations("components.finance.bankSheet");
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"read" | "save" | null>(null);

  const fileError = (code: string) =>
    code === "tooManyRows" ? t("err.tooManyRows", { max: SHEET05_MAX_ROWS }) : code === "tooBig" ? t("err.tooBig", { max: MAX_MB }) : t(`err.${code}`);
  const tableName = (table: FoTable) => t(`bang.${table}`);

  async function read(f: File) {
    setBusy("read");
    setError(null);
    setPreview(null);
    setSelected(new Set());
    try {
      const fd = new FormData();
      fd.set("file", f);
      const r = await previewBankSheetImport(fd);
      if (r.ok) setPreview(r);
      else setError(fileError(r.error));
    } catch (err) {
      setError(actionErrorMessage(err, t("err.khongDocDuoc")));
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (!file || !preview) return;
    setBusy("save");
    try {
      const fd = new FormData();
      fd.set("file", file);
      fd.set("fileHash", preview.fileHash);
      fd.set("signature", preview.signature);
      fd.set("selected", JSON.stringify([...selected]));
      const r = await confirmBankSheetImport(fd);
      if (r.ok) {
        const created = r.created["05"] + r.created["06A"] + r.created["06B"];
        // OGS-432: dòng Lỗi của bản xem trước + dòng máy chủ chặn lúc lưu đều bị bỏ qua — báo số + mã dòng.
        const skipped = r.skippedErrors + r.skippedRows.length;
        if (skipped > 0) {
          const codes = r.skippedRows.slice(0, 5).map((x) => `${x.code}: ${x.message}`);
          toast.warning(t("ketQuaBoQua", { created, updated: r.updated, skipped }), codes.length ? { description: codes.join(" · "), duration: 12_000 } : undefined);
        } else toast.success(t("ketQua", { created, updated: r.updated }));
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

  const selectable = useMemo(() => (preview ? preview.diffs.filter((d) => !d.blocked).map((d) => d.id) : []), [preview]);
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allSelected = selectable.length > 0 && selectable.every((id) => selected.has(id));
  const newCount = preview ? FO_TABLES.reduce((s, tb) => s + preview.counts[tb].new, 0) : 0;
  const hasErrors = !!preview && preview.errors.length > 0;
  const nothing = !!preview && newCount === 0 && selected.size === 0;
  const empty = (v: string) => v || t("trong");

  const diffColumns: OsColumn<FoDiffRow>[] = [
    {
      key: "pick",
      header: t("cot.chon"),
      className: "w-12",
      mobile: "status",
      cell: (r) => (
        <input
          type="checkbox"
          className="size-4 accent-os-accent"
          checked={selected.has(r.id)}
          disabled={!!r.blocked || busy !== null}
          onChange={() => toggle(r.id)}
          aria-label={t("chonDong", { key: r.key })}
        />
      ),
    },
    { key: "table", header: t("cot.bang"), className: "whitespace-nowrap", mobile: "meta", cell: (r) => tableName(r.table) },
    {
      key: "key",
      header: t("cot.khoa"),
      mobile: "title",
      cell: (r) => (
        <div>
          <span className="font-semibold text-os-ink">{r.key}</span>
          {r.blocked && <p className="mt-0.5 text-[11px] font-medium text-amber-800">{t(`chan.${r.blocked.reason}`, { value: r.blocked.value ?? "" })}</p>}
        </div>
      ),
    },
    { key: "col", header: t("cot.cot"), mobile: "meta", cell: (r) => <Stack items={r.diffs.map((d) => d.col)} /> },
    { key: "os", header: t("cot.soOs"), className: "text-right tabular-nums", mobile: "meta", cell: (r) => <Stack items={r.diffs.map((d) => empty(d.os))} /> },
    { key: "file", header: t("cot.soSheet"), className: "text-right tabular-nums", mobile: "meta", cell: (r) => <Stack items={r.diffs.map((d) => empty(d.file))} className="font-medium text-amber-900" /> },
  ];
  const errorColumns: OsColumn<FoErrorRow>[] = [
    { key: "table", header: t("cot.bang"), className: "whitespace-nowrap", mobile: "meta", cell: (r) => tableName(r.table) },
    { key: "line", header: t("cot.dong"), className: "w-14 text-right tabular-nums", mobile: "meta", cell: (r) => r.line },
    { key: "key", header: t("cot.khoa"), mobile: "title", cell: (r) => <span className="font-semibold">{r.key || t("trong")}</span> },
    {
      key: "issues",
      header: t("cot.loi"),
      mobile: "meta",
      cell: (r) => (
        <ul className="space-y-0.5 text-[12px] text-red-700">
          {r.issues.map((i, k) => (
            <li key={k}>{t(`issue.${i.code}`, { col: i.col, value: i.value ?? "" })}</li>
          ))}
        </ul>
      ),
    },
  ];

  return (
    <FinModal
      open
      title={t("tieuDe")}
      onClose={onClose}
      busy={busy === "save"}
      width={1040}
      footer={
        <>
          {preview && (
            <span className={cn("mr-auto text-[12px]", hasErrors ? "font-medium text-amber-800" : "text-slate-600")} aria-live="polite">
              {nothing ? t("khongCoGi") : t("seLuu", { created: newCount, updated: selected.size })}
              {hasErrors && ` · ${t("coLoiBoQua", { count: preview.errors.length })}`}
            </span>
          )}
          <button type="button" onClick={onClose} disabled={busy === "save"} className={BTN_GHOST}>
            {t("huy")}
          </button>
          <button type="button" onClick={save} disabled={!preview || nothing || busy !== null} className={OS_ACTION_CLASS}>
            {busy === "save" ? t("dangLuu") : t("luu")}
          </button>
        </>
      }
    >
      <p className="mb-3 text-[12px] leading-relaxed text-slate-600">{t("goiY")}</p>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx"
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
        {busy === "read" && (
          <span role="status" className="text-[12px] text-slate-500">
            {t("dangDoc")}
          </span>
        )}
      </div>
      {error && (
        <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[12px] font-medium text-red-700">
          {error}
        </p>
      )}
      {preview && (
        <div className="space-y-4">
          <ul className="grid gap-2 sm:grid-cols-3" aria-label={t("tomTat")}>
            {FO_TABLES.map((tb) => (
              <li key={tb} className="rounded-lg border border-os-line bg-os-surface px-3 py-2 text-[12px]">
                <p className="font-semibold text-slate-800">{tableName(tb)}</p>
                <p className="mt-0.5 text-slate-600">{t("dem", { new: preview.counts[tb].new, dup: preview.counts[tb].dup, error: preview.counts[tb].error })}</p>
              </li>
            ))}
          </ul>
          {preview.errors.length > 0 && (
            <section>
              <h3 className="mb-1.5 text-[13px] font-semibold text-red-700">{t("loiTieuDe", { count: preview.errors.length })}</h3>
              <OsTable columns={errorColumns} rows={preview.errors} rowKey={(r) => `${r.table}:${r.line}`} />
            </section>
          )}
          <section>
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              <h3 className="text-[13px] font-semibold text-slate-800">{t("lechTieuDe", { count: preview.diffs.length })}</h3>
              {selectable.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelected(allSelected ? new Set() : new Set(selectable))}
                  disabled={busy !== null}
                  className="ml-auto text-[12px] font-medium text-os-accent hover:underline"
                >
                  {allSelected ? t("boChonTatCa") : t("chonTatCa")}
                </button>
              )}
            </div>
            <p className="mb-2 text-[12px] text-slate-600">{t("lechGoiY")}</p>
            <OsTable
              columns={diffColumns}
              rows={preview.diffs}
              rowKey={(r) => r.id}
              empty={<p className="py-4 text-center text-[13px] text-slate-600">{t("khongLech")}</p>}
            />
          </section>
        </div>
      )}
    </FinModal>
  );
}

function Stack({ items, className }: { items: string[]; className?: string }) {
  return (
    <ul className={cn("space-y-0.5 text-[12px]", className)}>
      {items.map((x, i) => (
        <li key={i} className="whitespace-nowrap">
          {x}
        </li>
      ))}
    </ul>
  );
}

// ---------- Xuất Excel (FO) ----------

/** Các tháng từ tháng bắt đầu công ty tới `thisMonth`, mới nhất trước. */
function monthOptions(thisMonth: string): string[] {
  const [sy, sm] = COMPANY_START_MONTH.split("-").map(Number);
  const [ty, tm] = thisMonth.split("-").map(Number);
  const count = (ty - sy) * 12 + (tm - sm) + 1;
  return count > 0 ? monthsEndingAt(thisMonth, count).reverse() : [thisMonth];
}

export function BankSheetExportButton({ thisMonth }: { thisMonth: string }) {
  const t = useTranslations("components.finance.bankSheet");
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(thisMonth);
  const labelId = useId();
  const months = useMemo(() => monthOptions(thisMonth), [thisMonth]);
  const href = `/api/finance/bank-sheet-export?month=${encodeURIComponent(month)}`;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cn(BTN_GHOST, "h-8 px-3 text-[12px]")}>
        <Download size={13} aria-hidden /> {t("nutXuat")}
      </button>
      {open && (
        <FinModal
          open
          title={t("export.tieuDe")}
          onClose={() => setOpen(false)}
          width={520}
          footer={
            <>
              <button type="button" onClick={() => setOpen(false)} className={BTN_GHOST}>
                {t("export.dong")}
              </button>
              <a href={href} download onClick={() => setOpen(false)} className={OS_ACTION_CLASS}>
                <Download size={12} aria-hidden /> {t("export.taiFile")}
              </a>
            </>
          }
        >
          <div className="space-y-3">
            <div>
              <p id={labelId} className="mb-1 text-[12px] font-medium text-slate-700">
                {t("export.ky")}
              </p>
              <CustomSelect
                value={month}
                onChange={setMonth}
                fullWidth
                options={[{ value: "all", label: t("export.toanBo") }, ...months.map((m) => ({ value: m, label: m }))]}
                aria-labelledby={labelId}
              />
            </div>
            <p className="text-[12px] leading-relaxed text-slate-600">{t("export.goiY")}</p>
          </div>
        </FinModal>
      )}
    </>
  );
}
