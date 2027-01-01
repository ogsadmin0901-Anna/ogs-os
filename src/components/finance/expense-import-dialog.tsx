"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCheck, FileUp, Upload } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { OS_ACTION_CLASS, OsTable, StatusChip, type OsColumn, type StatusTone } from "@/components/os/os-ui";
import { BTN_GHOST, FinModal, useFinFmt } from "@/components/finance/finance-ui";
import { actionErrorMessage } from "@/lib/action-error";
import {
  approveFoBatch,
  confirmExpenseImport,
  previewExpenseImport,
  previewFoBatchApproval,
  type ExpenseImportPreview,
  type FoBatchPreview,
} from "@/actions/finance-expense-import";
import { FO_APPROVED, SHEET04_LABELS, SHEET04_MAX_ROWS, type Sheet04Label, type Sheet04PreviewRow, type Sheet04Warning } from "@/lib/finance/expense-sheet04-model";
import { cn } from "@/lib/utils";

// OGS-432 — tab Chi phí & Thanh toán › Khoản chi:
//  - Nút "Nhập khoản chi" (finance.manage): chọn file FO (sheet 04 Expense & Payment, tiêu đề hàng 4) → máy chủ đối chiếu → mỗi dòng 1 nhãn
//    Mới / Cảnh báo / Bỏ qua / Lỗi (số dòng Excel + lý do + trạng thái duyệt bên FO) → "Lưu" chỉ tạo dòng Mới + Cảnh báo, luôn Chờ duyệt.
//    Đợt chi không tạo từ cột Paid Amount (có khi nhập ngân hàng sheet 05, 06).
//  - Nút "Duyệt các khoản FO đã Approved" (chỉ CEO): xem số khoản sẽ duyệt + khoản bị chặn vì kỳ đã chốt → xác nhận → Đã duyệt.
// Máy chủ kiểm quyền + đọc lại dữ liệu khi lưu / duyệt. Thẻ bảng xếp dọc trên điện thoại (OsTable).

const LABEL_TONE: Record<Sheet04Label, StatusTone> = { NEW: "blue", WARN: "yellow", SKIP: "gray", ERROR: "red" };
const MAX_MB = 4;

type Preview = Extract<ExpenseImportPreview, { ok: true }>;

export function ExpenseImportButton() {
  const t = useTranslations("components.finance.expenseImport");
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cn(BTN_GHOST, "h-8 px-3 text-[12px]")}>
        <Upload size={13} aria-hidden /> {t("nutNhap")}
      </button>
      {open && <ExpenseImportDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function ExpenseImportDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations("components.finance.expenseImport");
  const f = useFinFmt();
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"read" | "save" | null>(null);
  const [filter, setFilter] = useState<"" | Sheet04Label>("");

  const fileError = (code: string) => (code === "tooManyRows" ? t("err.tooManyRows", { max: SHEET04_MAX_ROWS }) : code === "tooBig" ? t("err.tooBig", { max: MAX_MB }) : t(`err.${code}`));

  async function read(file: File) {
    setBusy("read");
    setError(null);
    setPreview(null);
    setFilter("");
    try {
      const fd = new FormData();
      fd.set("file", file);
      const r = await previewExpenseImport(fd);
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
      fd.set("newCodes", JSON.stringify(preview.newCodes));
      const r = await confirmExpenseImport(fd);
      if (r.ok) {
        toast.success(t("ketQua", { created: r.created, warn: r.warn, skipped: r.skipped, error: r.error, vendors: r.vendors }));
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

  const warnText = (w: Sheet04Warning) => {
    if (w.code === "totalPayableDiff") {
      const [file, os] = (w.value ?? "").split("|").map(Number);
      return t("warn.totalPayableDiff", { col: w.col, file: f.vnd(file || 0), os: f.vnd(os || 0) });
    }
    return t(`warn.${w.code}`, { col: w.col, value: w.value ?? "" });
  };
  const rows = preview ? preview.rows.filter((r) => !filter || r.label === filter) : [];
  const labelText = (l: Sheet04Label) => t(`label.${l}`);
  const columns: OsColumn<Sheet04PreviewRow>[] = [
    { key: "line", header: t("cot.dong"), className: "w-14 text-right tabular-nums", mobile: "meta", cell: (r) => t("dongSo", { line: r.line }) },
    { key: "code", header: "Transaction_ID", mobile: "title", cell: (r) => <span className="font-semibold">{r.code || "—"}</span> },
    { key: "label", header: t("cot.nhan"), mobile: "status", cell: (r) => <StatusChip label={labelText(r.label)} tone={LABEL_TONE[r.label]} /> },
    {
      key: "fo",
      header: t("cot.foDuyet"),
      className: "whitespace-nowrap",
      mobile: "meta",
      cell: (r) => (r.foApproval === FO_APPROVED ? <StatusChip label={FO_APPROVED} tone="green" /> : r.foApproval ? r.foApproval : <span className="text-slate-500">{t("foTrong")}</span>),
    },
    { key: "date", header: t("cot.ngayChi"), className: "whitespace-nowrap", mobile: "meta", cell: (r) => (r.date ? f.ymd(r.date) : "—") },
    { key: "payable", header: t("cot.tongPhaiTra"), className: "text-right tabular-nums whitespace-nowrap", mobile: "meta", cell: (r) => (r.payable === null ? "—" : f.vnd(r.payable)) },
    {
      key: "detail",
      header: t("cot.chiTiet"),
      mobile: "meta",
      cell: (r) =>
        r.label === "SKIP" ? (
          <span className="text-[12px] text-slate-600">{t("daCo")}</span>
        ) : r.issues.length === 0 && r.warnings.length === 0 ? (
          <span className="text-[12px] text-slate-600">{t("seTao")}</span>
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
          </ul>
        ),
    },
  ];
  const newCount = preview?.newCodes.length ?? 0;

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
            <span className="mr-auto text-[12px] text-slate-600" aria-live="polite">
              {newCount > 0 ? t("seTaoSo", { count: newCount, skipped: preview.counts.SKIP, error: preview.counts.ERROR }) : t("khongCoDongMoi", { skipped: preview.counts.SKIP })}
            </span>
          )}
          <button type="button" onClick={onClose} disabled={busy === "save"} className={BTN_GHOST}>
            {t("huy")}
          </button>
          <button type="button" onClick={save} disabled={!preview || newCount === 0 || busy !== null} className={OS_ACTION_CLASS}>
            {busy === "save" ? t("dangLuu") : t("luu")}
          </button>
        </>
      }
    >
      <p className="mb-2 text-[12px] leading-relaxed text-slate-600">{t("goiY")}</p>
      <p className="mb-3 rounded-md border border-sky-100 bg-sky-50 px-3 py-2 text-[12px] leading-relaxed text-slate-700">{t("nhacDotChi")}</p>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          aria-label={t("chonFile")}
          onChange={(e) => {
            const picked = e.target.files?.[0] ?? null;
            e.target.value = "";
            if (!picked) return;
            setFile(picked);
            void read(picked);
          }}
        />
        <button type="button" onClick={() => inputRef.current?.click()} disabled={busy !== null} className={BTN_GHOST}>
          <FileUp size={13} aria-hidden /> {file ? t("chonFileKhac") : t("chonFile")}
        </button>
        {file && <span className="min-w-0 truncate text-[12px] text-slate-600">{file.name}</span>}
        {busy === "read" && (
          <span className="text-[12px] text-slate-500" role="status">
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
        <>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <p className="text-[12px] font-medium text-slate-700" aria-live="polite">
              {t("dem", { new: preview.counts.NEW, warn: preview.counts.WARN, error: preview.counts.ERROR, skip: preview.counts.SKIP })}
              {newCount > 0 && <span className="text-slate-600">{` · ${t("demFo", { approved: preview.counts.foApproved, other: preview.counts.foOther })}`}</span>}
              {preview.newVendors > 0 && <span className="text-amber-700">{` · ${t("nccMoi", { count: preview.newVendors })}`}</span>}
            </p>
            <div className="ml-auto">
              <CustomSelect
                variant="filter"
                label={t("loc")}
                allValue=""
                value={filter}
                onChange={(v) => setFilter(v as "" | Sheet04Label)}
                options={[{ value: "", label: t("tatCa") }, ...SHEET04_LABELS.map((l) => ({ value: l, label: `${labelText(l)} (${preview.counts[l]})` }))]}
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

// ---------- CEO duyệt một lượt ----------

export function FoBatchApproveButton() {
  const t = useTranslations("components.finance.expenseImport.batch");
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cn(BTN_GHOST, "h-8 px-3 text-[12px]")}>
        <CheckCheck size={13} aria-hidden /> {t("nut")}
      </button>
      {open && <FoBatchApproveDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function FoBatchApproveDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations("components.finance.expenseImport.batch");
  const router = useRouter();
  const [data, setData] = useState<FoBatchPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"load" | "save" | null>("load");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    previewFoBatchApproval()
      .then((d) => {
        if (!alive) return;
        setData(d);
        setError(null);
        setBusy(null);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setError(actionErrorMessage(err, t("khongTaiDuoc")));
        setBusy(null);
      });
    return () => {
      alive = false;
    };
  }, [attempt, t]);

  const reload = () => {
    setBusy("load");
    setAttempt((n) => n + 1);
  };

  async function approve() {
    if (!data || data.codes.length === 0) return;
    setBusy("save");
    try {
      const fd = new FormData();
      fd.set("codes", JSON.stringify(data.codes));
      const r = await approveFoBatch(fd);
      if (r.ok) {
        toast.success(t("daDuyet", { count: r.approved }));
        router.refresh();
        onClose();
        return;
      }
      toast.error(t(r.error === "changed" ? "daDoi" : "khongCo"));
      reload();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongDuyetDuoc")));
      setBusy(null);
    }
  }

  const count = data?.codes.length ?? 0;
  return (
    <FinModal
      open
      title={t("tieuDe")}
      onClose={onClose}
      busy={busy === "save"}
      width={640}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy === "save"} className={BTN_GHOST}>
            {t("huy")}
          </button>
          <button type="button" onClick={approve} disabled={count === 0 || busy !== null} className={OS_ACTION_CLASS}>
            {busy === "save" ? t("dangDuyet") : t("xacNhan", { count })}
          </button>
        </>
      }
    >
      <p className="mb-3 text-[12px] leading-relaxed text-slate-600">{t("goiY")}</p>
      {busy === "load" && (
        <p className="text-[12px] text-slate-500" role="status">
          {t("dangTai")}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[12px] font-medium text-red-700">
          {error}
        </p>
      )}
      {data && (
        <div className="space-y-3 text-[13px]">
          <p className="font-medium text-slate-800">{count > 0 ? t("seDuyet", { count }) : t("khongCoKhoan")}</p>
          {count > 0 && <p className="max-h-32 overflow-y-auto break-words rounded-md bg-slate-50 px-3 py-2 text-[12px] text-slate-600">{data.codes.join(", ")}</p>}
          {data.locked.length > 0 && (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
              <p className="font-medium">{t("biChan", { count: data.locked.length })}</p>
              <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto">
                {data.locked.map((l) => (
                  <li key={l.code}>{t("kyDaChot", { code: l.code, month: l.month })}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </FinModal>
  );
}
