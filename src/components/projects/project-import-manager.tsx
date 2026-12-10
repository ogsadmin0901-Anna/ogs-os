"use client";

// Cài đặt space → Nhập dự án (OGS-112, chỉ Admin): Bước 1 chọn space CRM + file → Xem trước (không ghi gì) · Bước 2 bấm Nhập (hỏi xác
// nhận, máy chủ đọc lại file + kiểm lại, ghi 1 transaction; còn dòng Lỗi → nút Nhập khoá) · Lịch sử lô: tải báo cáo đối soát / Hoàn tác.
// Chữ song ngữ VI / EN (project-import-i18n.ts). Máy chủ tự kiểm Admin ở mọi action — ẩn mục ở menu chỉ là phụ.

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  confirmProjectImport,
  previewProjectImport,
  undoProjectImport,
  type ProjectUndoBlocker,
} from "@/actions/project-import";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CustomSelect } from "@/components/custom-select";
import { isActionError, isNetworkError, actionErrorMessage } from "@/lib/action-error";
import { piText, type PiLocale, type PiTranslator } from "@/lib/import/project-import-i18n";
import type { ProjectPreview } from "@/lib/import/project-import";
import {
  customerText,
  issueText,
  ownerText,
  projectImportReportHref,
  serviceText,
  vnDateTimeText,
  type Issue,
  type ProjectBatchView,
  type ProjectEntryAction,
} from "@/lib/import/project-import-view";
import { cn } from "@/lib/utils";

const BTN = "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-semibold disabled:cursor-not-allowed disabled:opacity-50";
const BTN_PRIMARY = `${BTN} bg-blue-600 text-white hover:bg-blue-700`;
const BTN_LINE = `${BTN} border border-slate-200 bg-white text-slate-700 hover:bg-slate-50`;
const CARD = "rounded-lg border border-slate-200 bg-white p-4";
const TH = "whitespace-nowrap px-2 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500";
const TD = "px-2 py-1.5 align-top text-[12px] text-slate-700";
const DASH = "—";

const ACTION_STYLE: Record<ProjectEntryAction, string> = {
  CREATE: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  ERROR: "bg-red-50 text-red-700 ring-red-200",
};

function failText(err: unknown, t: PiTranslator): string {
  if (isNetworkError(err)) return t("common.network");
  if (isActionError(err)) return actionErrorMessage(err, t("common.error"));
  return t("common.error");
}

export function ProjectImportManager({
  spaceId,
  locale,
  batches,
  crmSpaces,
}: {
  spaceId: string;
  locale: PiLocale;
  batches: ProjectBatchView[] | null;
  crmSpaces: { id: string; label: string }[];
}) {
  const t = useMemo(() => piText(locale), [locale]);
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [crmSpaceId, setCrmSpaceId] = useState(crmSpaces.length === 1 ? crmSpaces[0].id : "");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ProjectPreview | null>(null);
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const [busy, setBusy] = useState<"preview" | "import" | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [undoTarget, setUndoTarget] = useState<ProjectBatchView | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [undoResult, setUndoResult] = useState<{ text: string; blockers: ProjectUndoBlocker[] } | null>(null);

  const issue = (i: Issue) => t(i.key, i.vars);

  function reset() {
    setPreview(null);
    setMessage(null);
  }

  async function runPreview() {
    if (busy) return;
    if (!crmSpaceId) { setMessage({ tone: "error", text: t("step1.needCrm") }); return; }
    if (!file) { setMessage({ tone: "error", text: t("step1.needFile") }); return; }
    setBusy("preview");
    reset();
    try {
      const fd = new FormData();
      fd.set("file", file);
      fd.set("crmSpaceId", crmSpaceId);
      const r = await previewProjectImport(spaceId, fd);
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
      fd.set("crmSpaceId", preview.crmSpaceId);
      fd.set("fileHash", preview.fileHash);
      fd.set("planHash", preview.planHash);
      const r = await confirmProjectImport(spaceId, fd);
      setConfirmOpen(false);
      if (r.ok) {
        const text = t("step2.done", { code: r.code, count: r.created, matched: r.reconcile.matched, expected: r.reconcile.expected });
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
      const r = await undoProjectImport(spaceId, undoTarget.code);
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
  // Khoá Nhập khi còn BẤT KỲ dòng Lỗi nào (spec mục 7) — máy chủ kiểm lại lúc ghi.
  const canImport = !!preview && !!totals && totals.error === 0 && totals.create > 0 && !busy;

  return (
    <div className="space-y-4">
      {/* Bước 1 */}
      <section className={CARD} aria-labelledby="pi-step1">
        <h2 id="pi-step1" className="text-[14px] font-semibold text-slate-900">{t("step1.title")}</h2>
        <p className="mt-1 text-[12px] text-slate-500">{t("step1.hint")}</p>
        <div className="mt-3 max-w-sm">
          <label id="pi-crm-label" className="mb-1 block text-[12px] font-medium text-slate-700">{t("step1.crmSpace")}</label>
          <CustomSelect
            aria-labelledby="pi-crm-label"
            size="sm"
            value={crmSpaceId}
            placeholder={t("step1.needCrm")}
            disabled={!!busy}
            options={crmSpaces.map((s) => ({ value: s.id, label: s.label }))}
            onChange={(v) => { setCrmSpaceId(v); reset(); }}
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className={cn(BTN_LINE, "cursor-pointer")}>
            {t("step1.choose")}
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              className="sr-only"
              disabled={!!busy}
              onChange={(e) => { setFile(e.target.files?.[0] ?? null); reset(); }}
            />
          </label>
          <span className="max-w-[320px] truncate text-[12px] text-slate-600" title={file?.name}>{file?.name ?? t("step1.noFile")}</span>
          <button type="button" className={BTN_PRIMARY} onClick={() => void runPreview()} disabled={!file || !crmSpaceId || !!busy}>
            {busy === "preview" ? t("step1.previewing") : t("step1.preview")}
          </button>
        </div>
        {message && (
          <p
            role={message.tone === "error" ? "alert" : "status"}
            className={cn("mt-3 rounded-md px-3 py-2 text-[12px]", message.tone === "error" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700")}
          >
            {message.text}
          </p>
        )}
      </section>

      {/* Bước 2 — bảng xem trước (chỉ đọc) */}
      {preview && totals && (
        <section className={CARD} aria-labelledby="pi-step2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="pi-step2" className="text-[14px] font-semibold text-slate-900">{t("step2.title")}</h2>
              <p className="mt-1 text-[13px] font-semibold text-slate-800">{t("step2.summary", { rows: totals.rows, create: totals.create, error: totals.error })}</p>
              <p className="text-[12px] text-slate-500">{preview.fileName} · {preview.crmSpaceLabel}</p>
            </div>
            <button type="button" className={BTN_PRIMARY} disabled={!canImport} onClick={() => setConfirmOpen(true)}>
              {busy === "import" ? t("step2.importing") : t("step2.import")}
            </button>
          </div>
          {totals.error > 0 && <p role="alert" className="mt-2 rounded-md bg-red-50 px-3 py-2 text-[12px] text-red-700">{t("step2.hasErrors", { error: totals.error })}</p>}
          <p className="mt-2 rounded-md bg-slate-50 px-3 py-2 text-[12px] text-slate-600">{t("step2.statusNote")}</p>
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full border-collapse">
              <thead className="border-b border-slate-200 bg-slate-50">
                <tr>
                  <th className={cn(TH, "text-right")}>{t("col.row")}</th>
                  <th className={TH}>{t("col.projectCode")}</th>
                  <th className={TH}>{t("col.customer")}</th>
                  <th className={TH}>{t("col.service")}</th>
                  <th className={TH}>{t("col.owner")}</th>
                  <th className={TH}>{t("col.status")}</th>
                  <th className={TH}>{t("col.action")}</th>
                  <th className={TH}>{t("col.reason")}</th>
                </tr>
              </thead>
              <tbody>
                {preview.entries.map((e) => (
                  <tr key={e.rowNumber} className={cn("border-b border-slate-100", e.action === "ERROR" && "bg-red-50/40")}>
                    <td className={cn(TD, "text-right tabular-nums text-slate-500")}>{e.rowNumber}</td>
                    <td className={cn(TD, "min-w-[180px]")}>
                      <span className="block whitespace-nowrap font-mono font-semibold">{e.projectCode || DASH}</span>
                      <span className="block text-slate-600">{e.name || DASH}</span>
                    </td>
                    <td className={cn(TD, "min-w-[160px]", !e.customerMatched && "text-red-700")}>{customerText(e, t)}</td>
                    <td className={cn(TD, !e.service.matched && "text-red-700")}>{serviceText(e, t)}</td>
                    <td className={cn(TD, !e.owner.matched && e.owner.raw ? "text-red-700" : undefined)}>{ownerText(e, t)}</td>
                    <td className={cn(TD, "min-w-[140px] text-slate-500")}>{t("status.default")}</td>
                    <td className={TD}>
                      <span className={cn("inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold ring-1", ACTION_STYLE[e.action])}>{t(`action.${e.action}`)}</span>
                    </td>
                    <td className={cn(TD, "min-w-[240px]")}>
                      {e.reasons.length > 0 && <span className="text-red-700">{issueText(e.reasons, t)}</span>}
                      {e.warnings.length > 0 && <span className="block text-amber-700">{issueText(e.warnings, t)}</span>}
                      {!e.reasons.length && !e.warnings.length && DASH}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Lịch sử lô */}
      <section className={CARD} aria-labelledby="pi-history">
        <h2 id="pi-history" className="text-[14px] font-semibold text-slate-900">{t("history.title")}</h2>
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
                  <th className={cn(TH, "text-right")}>{t("history.reconcile")}</th>
                  <th className={TH}>{t("history.status")}</th>
                  <th className={TH}>{t("history.rolledBack")}</th>
                  <th className={TH} />
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.code} className="border-b border-slate-100">
                    <td className={cn(TD, "whitespace-nowrap font-mono")}>{b.code}</td>
                    <td className={cn(TD, "max-w-[220px] truncate")} title={b.fileName}>{b.fileName || DASH}</td>
                    <td className={TD}>{b.confirmedBy}</td>
                    <td className={cn(TD, "whitespace-nowrap")}>{vnDateTimeText(b.confirmedAt)}</td>
                    <td className={cn(TD, "text-right tabular-nums")}>{b.totals.create}</td>
                    <td className={cn(TD, "text-right tabular-nums")}>{`${b.reconcile.matched}/${b.reconcile.expected}`}</td>
                    <td className={TD}>
                      <span className={cn("whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold", b.status === "ROLLED_BACK" ? "bg-slate-100 text-slate-600" : "bg-emerald-50 text-emerald-700")}>
                        {t(`status.${b.status}`)}
                      </span>
                    </td>
                    <td className={TD}>{b.rolledBackAt ? `${b.rolledBackBy ?? ""} · ${vnDateTimeText(b.rolledBackAt)}` : DASH}</td>
                    <td className={cn(TD, "whitespace-nowrap text-right")}>
                      <div className="flex justify-end gap-1.5">
                        <a className={BTN_LINE} href={projectImportReportHref(spaceId, b.code)} download>{t("history.download")}</a>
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
