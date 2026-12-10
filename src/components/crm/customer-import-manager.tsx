"use client";

// Cài đặt CRM → Nhập khách (OGS-92, chỉ Admin): Bước 1 chọn file → Xem trước (không ghi gì) · Bước 2 bấm Nhập (hỏi xác nhận, máy chủ
// đọc lại file + kiểm lại, ghi 1 transaction) · Lịch sử lô: tải báo cáo đối soát (xlsx) / Hoàn tác. Chữ song ngữ VI / EN
// (customer-import-i18n.ts). Máy chủ tự kiểm Admin ở mọi action — ẩn mục ở menu chỉ là phụ.

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  confirmCustomerImport,
  previewCustomerImport,
  undoCustomerImport,
  type UndoBlocker,
} from "@/actions/crm-customer-import";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { isActionError, isNetworkError, actionErrorMessage } from "@/lib/action-error";
import { ciText, type CiLocale, type CiTranslator } from "@/lib/import/customer-import-i18n";
import type { ReferencePreview } from "@/lib/import/customer-import";
import {
  customerImportReportHref,
  issueText,
  leadSourceText,
  ownerText,
  vnDateTimeText,
  type CustomerBatchView,
  type EntryAction,
  type Issue,
} from "@/lib/import/customer-import-view";
import { cn } from "@/lib/utils";

const BTN = "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-semibold disabled:cursor-not-allowed disabled:opacity-50";
const BTN_PRIMARY = `${BTN} bg-blue-600 text-white hover:bg-blue-700`;
const BTN_LINE = `${BTN} border border-slate-200 bg-white text-slate-700 hover:bg-slate-50`;
const CARD = "rounded-lg border border-slate-200 bg-white p-4";
const TH = "whitespace-nowrap px-2 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500";
const TD = "px-2 py-1.5 align-top text-[12px] text-slate-700";

const ACTION_STYLE: Record<EntryAction, string> = {
  CREATE: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  SKIP: "bg-amber-50 text-amber-700 ring-amber-200",
  ERROR: "bg-red-50 text-red-700 ring-red-200",
};

/** Lỗi gọi máy chủ → câu báo (mất mạng / máy chủ từ chối / lỗi lạ). Dữ liệu không đổi. */
function failText(err: unknown, t: CiTranslator): string {
  if (isNetworkError(err)) return t("common.network");
  if (isActionError(err)) return actionErrorMessage(err, t("common.error"));
  return t("common.error");
}

export function CustomerImportManager({ spaceId, locale, batches }: { spaceId: string; locale: CiLocale; batches: CustomerBatchView[] | null }) {
  const t = useMemo(() => ciText(locale), [locale]);
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ReferencePreview | null>(null);
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const [busy, setBusy] = useState<"preview" | "import" | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [undoTarget, setUndoTarget] = useState<CustomerBatchView | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [undoResult, setUndoResult] = useState<{ text: string; blockers: UndoBlocker[] } | null>(null);

  const issue = (i: Issue) => t(i.key, i.vars);

  function pickFile(f: File | null) {
    setFile(f);
    setPreview(null);
    setMessage(null);
  }

  async function runPreview() {
    if (busy) return;
    if (!file) { setMessage({ tone: "error", text: t("step1.needFile") }); return; }
    setBusy("preview");
    setMessage(null);
    setPreview(null);
    try {
      const fd = new FormData();
      fd.set("file", file);
      const r = await previewCustomerImport(spaceId, fd);
      if (r.ok) setPreview(r.preview);
      else setMessage({ tone: "error", text: issue(r.error) });
    } catch (err) {
      setMessage({ tone: "error", text: failText(err, t) });
    } finally {
      setBusy(null);
    }
  }

  async function runImport() {
    if (busy || !file || !preview) return;
    setBusy("import");
    try {
      const fd = new FormData();
      fd.set("file", file);
      fd.set("fileHash", preview.fileHash);
      fd.set("planHash", preview.planHash);
      const r = await confirmCustomerImport(spaceId, fd);
      setConfirmOpen(false);
      if (r.ok) {
        const text = t("step2.done", { code: r.code, count: r.created });
        toast.success(text);
        setMessage({ tone: "ok", text });
        setPreview(null);
        setFile(null);
        if (fileRef.current) fileRef.current.value = "";
        router.refresh();
      } else {
        setMessage({ tone: "error", text: issue(r.error) });
      }
    } catch (err) {
      setConfirmOpen(false);
      setMessage({ tone: "error", text: failText(err, t) });
    } finally {
      setBusy(null);
    }
  }

  async function runUndo() {
    if (!undoTarget || undoing) return;
    setUndoing(true);
    try {
      const r = await undoCustomerImport(spaceId, undoTarget.code);
      if (r.ok) {
        const text = t("history.undoDone", { code: r.code, count: r.deleted });
        toast.success(text);
        setUndoResult({ text, blockers: [] });
        router.refresh();
      } else {
        setUndoResult({ text: issue(r.error), blockers: r.blockers });
      }
    } catch (err) {
      setUndoResult({ text: failText(err, t), blockers: [] });
    } finally {
      setUndoing(false);
      setUndoTarget(null);
    }
  }

  const totals = preview?.totals;
  const canImport = !!preview && !!totals && totals.error === 0 && totals.create > 0 && !busy;

  return (
    <div className="space-y-4">
      {/* Bước 1 */}
      <section className={CARD} aria-labelledby="ci-step1">
        <h2 id="ci-step1" className="text-[14px] font-semibold text-slate-900">{t("step1.title")}</h2>
        <p className="mt-1 text-[12px] text-slate-500">{t("step1.hint")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className={cn(BTN_LINE, "cursor-pointer")}>
            {t("step1.choose")}
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              className="sr-only"
              disabled={!!busy}
              onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
            />
          </label>
          <span className="max-w-[320px] truncate text-[12px] text-slate-600" title={file?.name}>{file?.name ?? t("step1.noFile")}</span>
          <button type="button" className={BTN_PRIMARY} onClick={() => void runPreview()} disabled={!file || !!busy}>
            {busy === "preview" ? t("step1.previewing") : t("step1.preview")}
          </button>
        </div>
        {message && (
          <p
            role={message.tone === "error" ? "alert" : "status"}
            className={cn(
              "mt-3 rounded-md px-3 py-2 text-[12px]",
              message.tone === "error" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700",
            )}
          >
            {message.text}
          </p>
        )}
      </section>

      {/* Bước 2 — bảng xem trước */}
      {preview && totals && (
        <section className={CARD} aria-labelledby="ci-step2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="ci-step2" className="text-[14px] font-semibold text-slate-900">{t("step2.title")}</h2>
              <p className="mt-1 text-[13px] font-semibold text-slate-800">{t("step2.summary", { create: totals.create, skip: totals.skip, error: totals.error })}</p>
              <p className="text-[12px] text-slate-500">{preview.fileName} · {t("step2.rows", { rows: totals.rows, customers: totals.customers })}</p>
            </div>
            <button type="button" className={BTN_PRIMARY} disabled={!canImport} onClick={() => setConfirmOpen(true)}>
              {busy === "import" ? t("step2.importing") : t("step2.import")}
            </button>
          </div>
          {totals.error > 0 && <p role="alert" className="mt-2 rounded-md bg-red-50 px-3 py-2 text-[12px] text-red-700">{t("step2.hasErrors", { error: totals.error })}</p>}
          {totals.error === 0 && totals.create === 0 && <p className="mt-2 rounded-md bg-slate-50 px-3 py-2 text-[12px] text-slate-600">{t("step2.nothing")}</p>}
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full border-collapse">
              <thead className="border-b border-slate-200 bg-slate-50">
                <tr>
                  <th className={TH}>{t("col.code")}</th>
                  <th className={TH}>{t("col.name")}</th>
                  <th className={cn(TH, "text-right")}>{t("col.rows")}</th>
                  <th className={TH}>{t("col.action")}</th>
                  <th className={TH}>{t("col.reason")}</th>
                  <th className={TH}>{t("col.duplicate")}</th>
                  <th className={TH}>{t("col.owner")}</th>
                  <th className={TH}>{t("col.leadSource")}</th>
                  <th className={TH}>{t("col.contact")}</th>
                </tr>
              </thead>
              <tbody>
                {preview.entries.map((e, i) => (
                  <tr key={`${e.sourceCode}-${i}`} className="border-b border-slate-100">
                    <td className={cn(TD, "whitespace-nowrap font-mono")}>{e.sourceCode || "—"}</td>
                    <td className={TD}>{e.name || "—"}</td>
                    <td className={cn(TD, "text-right tabular-nums")} title={e.rowNumbers.join(", ")}>{e.rowNumbers.length}</td>
                    <td className={TD}>
                      <span className={cn("inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold ring-1", ACTION_STYLE[e.action])}>{t(`action.${e.action}`)}</span>
                    </td>
                    <td className={cn(TD, "min-w-[220px]")}>
                      {e.reasons.length > 0 && <span className={e.action === "ERROR" ? "text-red-700" : undefined}>{issueText(e.reasons, t)}</span>}
                      {e.warnings.length > 0 && <span className="block text-amber-700">{issueText(e.warnings, t)}</span>}
                      {!e.reasons.length && !e.warnings.length && "—"}
                    </td>
                    <td className={TD}>{e.duplicate ?? "—"}</td>
                    <td className={cn(TD, !e.owner.matched && e.owner.raw ? "text-red-700" : undefined)}>{ownerText(e, t)}</td>
                    <td className={cn(TD, !e.leadSource.matched && e.leadSource.raw ? "text-red-700" : undefined)}>{leadSourceText(e, t)}</td>
                    <td className={TD}>{e.contact ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Lịch sử lô */}
      <section className={CARD} aria-labelledby="ci-history">
        <h2 id="ci-history" className="text-[14px] font-semibold text-slate-900">{t("history.title")}</h2>
        {undoResult && (
          <div role={undoResult.blockers.length ? "alert" : "status"} className={cn("mt-2 rounded-md px-3 py-2 text-[12px]", undoResult.blockers.length ? "bg-red-50 text-red-700" : "bg-slate-50 text-slate-700")}>
            <div className="flex items-start justify-between gap-2">
              <p>{undoResult.text}</p>
              <button type="button" className="text-[11px] font-semibold underline" onClick={() => setUndoResult(null)}>{t("common.close")}</button>
            </div>
            {undoResult.blockers.length > 0 && (
              <ul className="mt-1 list-disc pl-5">
                {undoResult.blockers.map((b, i) => (
                  <li key={`${b.code}-${b.entityType}-${i}`}>
                    {t(b.kind === "edited" ? "blocker.edited" : "blocker.referenced", { code: b.code, type: t(`entity.${b.entityType}`), detail: b.detail })}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {batches === null ? (
          <p role="alert" className="mt-3 text-[12px] text-red-700">{t("history.loadError")}</p>
        ) : batches.length === 0 ? (
          <p className="mt-3 rounded-md border border-dashed border-slate-200 px-4 py-6 text-center text-[13px] text-slate-500">{t("history.empty")}</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full border-collapse">
              <thead className="border-b border-slate-200 bg-slate-50">
                <tr>
                  <th className={TH}>{t("history.code")}</th>
                  <th className={TH}>{t("history.file")}</th>
                  <th className={TH}>{t("history.confirmedBy")}</th>
                  <th className={TH}>{t("history.confirmedAt")}</th>
                  <th className={cn(TH, "text-right")}>{t("history.created")}</th>
                  <th className={TH}>{t("history.status")}</th>
                  <th className={TH}>{t("history.rolledBack")}</th>
                  <th className={TH} />
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.code} className="border-b border-slate-100">
                    <td className={cn(TD, "whitespace-nowrap font-mono")}>{b.code}</td>
                    <td className={cn(TD, "max-w-[220px] truncate")} title={b.fileName}>{b.fileName || "—"}</td>
                    <td className={TD}>{b.confirmedBy}</td>
                    <td className={cn(TD, "whitespace-nowrap")}>{vnDateTimeText(b.confirmedAt)}</td>
                    <td className={cn(TD, "text-right tabular-nums")}>{b.totals.create}</td>
                    <td className={TD}>
                      <span className={cn("whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold", b.status === "ROLLED_BACK" ? "bg-slate-100 text-slate-600" : "bg-emerald-50 text-emerald-700")}>
                        {t(`status.${b.status}`)}
                      </span>
                    </td>
                    <td className={TD}>{b.rolledBackAt ? `${b.rolledBackBy ?? ""} · ${vnDateTimeText(b.rolledBackAt)}` : "—"}</td>
                    <td className={cn(TD, "whitespace-nowrap text-right")}>
                      <div className="flex justify-end gap-1.5">
                        <a className={BTN_LINE} href={customerImportReportHref(spaceId, b.code)} download>{t("history.download")}</a>
                        <button
                          type="button"
                          className={BTN_LINE}
                          disabled={b.status !== "DONE" || undoing}
                          onClick={() => { setUndoResult(null); setUndoTarget(b); }}
                        >
                          {t("history.undo")}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={confirmOpen}
        title={t("step2.confirmTitle", { count: totals?.create ?? 0 })}
        description={t("step2.confirmText", { count: totals?.create ?? 0, file: preview?.fileName ?? "" })}
        confirmLabel={t("step2.import")}
        cancelLabel={t("common.cancel")}
        busy={busy === "import"}
        busyLabel={t("step2.importing")}
        onConfirm={() => void runImport()}
        onCancel={() => setConfirmOpen(false)}
      />
      <ConfirmDialog
        open={!!undoTarget}
        variant="danger"
        title={t("history.undoTitle", { code: undoTarget?.code ?? "" })}
        description={t("history.undoText", { count: undoTarget?.totals.create ?? 0 })}
        confirmLabel={t("history.undo")}
        cancelLabel={t("common.cancel")}
        busy={undoing}
        busyLabel={t("history.undoing")}
        onConfirm={() => void runUndo()}
        onCancel={() => setUndoTarget(null)}
      />
    </div>
  );
}
