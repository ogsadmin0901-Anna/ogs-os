"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Download, FileUp, Lock } from "lucide-react";
import { KpiCard, KpiGrid, OS_ACTION_CLASS, OsTable, SectionCard, StatusChip, type StatusTone } from "@/components/os/os-ui";
import { FinModal } from "@/components/finance/finance-ui";
import { useDataHubT } from "@/components/data-hub/data-hub-locale";
import { BTN_DANGER, BTN_GHOST, DhModalFooter, Hint } from "@/components/data-hub/data-hub-ui";
import { cancelFirstImport, confirmFirstImport, undoFirstImport, uploadFirstImport } from "@/actions/data-hub-import";
import { actionErrorMessage } from "@/lib/action-error";
import { formatDateTime } from "@/lib/data-hub/data-hub-i18n";
import {
  AVAILABLE_SOURCES,
  FIRST_IMPORT_SOURCES,
  sourceStatus,
  templateCsv,
  type FirstImportEntry,
  type FirstImportIssue,
  type FirstImportReasonKind,
  type FirstImportSource,
  type SourceStatus,
  type FirstImportBatchView,
  type FirstImportView,
  type UndoBlockerView,
} from "@/lib/import/first-import-view";
import { cn } from "@/lib/utils";

// Tab "Nhập dữ liệu lần đầu" của trang Hệ thống (OGS-206, Mockup V6.3 màn W12): 4 thẻ số · bảng 5 nguồn (chỉ SALES Master làm được) ·
// thẻ "Khách hàng (SALES Master)": file mẫu OGS-92, vùng tải file, bảng xem trước (dòng lệch tô đỏ + lý do, dòng tổng), Xác nhận nhập (CEO) /
// "Chờ CEO xác nhận", Huỷ lô; đã nhập → khoá vùng tải, CEO thấy "Hoàn tác lô" (hộp xác nhận). Máy chủ kiểm lại mọi quyền.

const STATUS_TONE: Record<SourceStatus, StatusTone> = { waiting: "gray", reconciled: "blue", imported: "green", notStarted: "gray" };
const REASON_TONE: Record<FirstImportReasonKind, StatusTone> = { missing: "yellow", format: "red", duplicate: "red", duplicateFile: "yellow" };
const UPLOAD_ID = "first-import-customer";

function useIssueText() {
  const t = useTranslations("components.dataHub.import.error");
  const { locale } = useDataHubT();
  return (issue: FirstImportIssue) => {
    const vars = { ...(issue.vars ?? {}) };
    if (typeof vars.time === "string") vars.time = formatDateTime(vars.time, locale);
    return t.has(issue.key) ? t(issue.key, vars) : t("unknown");
  };
}

export function FirstImportPanel({ view, canManageCeo }: { view: FirstImportView; canManageCeo: boolean }) {
  const t = useTranslations("components.dataHub.import");
  const current: FirstImportBatchView | null = view.pending[0] ?? null;
  const totals = current?.totals ?? view.imported?.totals ?? { rows: 0, valid: 0, invalid: 0 };
  const [onlyInvalid, setOnlyInvalid] = useState(false);
  const statusOf = (s: FirstImportSource) => sourceStatus(s, { imported: !!view.imported, pending: view.pending.length > 0 });
  const doneCount = FIRST_IMPORT_SOURCES.filter((s) => statusOf(s) === "imported").length;
  const focusUpload = () => {
    const el = document.getElementById(UPLOAD_ID);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
    el?.querySelector<HTMLInputElement>("input[type=file]")?.focus();
  };
  const showInvalid = () => {
    setOnlyInvalid(true);
    document.getElementById("first-import-preview")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="min-w-0" data-first-import>
      <KpiGrid cols={4} className="mb-[var(--os-block-gap)]">
        <KpiCard label={t("statRows")} value={String(totals.rows)} />
        <KpiCard label={t("statValid")} value={String(totals.valid)} />
        <KpiCard label={t("statInvalid")} value={String(current ? totals.invalid : 0)} danger={!!current && totals.invalid > 0} />
        <KpiCard label={t("statSources")} value={t("statSourcesValue", { n: doneCount, total: FIRST_IMPORT_SOURCES.length })} />
      </KpiGrid>

      <SectionCard title={t("sourcesTitle")} subtitle={t("processNote")}>
        <OsTable
          columns={[
            { key: "source", header: t("colSource"), mobile: "title", cell: (s) => <span className="font-medium text-os-ink">{t(`source.${s}.name`)}</span> },
            { key: "content", header: t("colContent"), cell: (s) => t(`source.${s}.content`) },
            { key: "rows", header: t("colRows"), cell: (s) => (AVAILABLE_SOURCES.includes(s) ? totals.rows : "—") },
            { key: "valid", header: t("colValid"), cell: (s) => (AVAILABLE_SOURCES.includes(s) ? totals.valid : "—") },
            {
              key: "invalid",
              header: t("colInvalid"),
              cell: (s) => (AVAILABLE_SOURCES.includes(s) ? <span className={cn(current && totals.invalid > 0 && "font-semibold text-os-danger")}>{current ? totals.invalid : 0}</span> : "—"),
            },
            { key: "status", header: t("colStatus"), mobile: "status", cell: (s) => <StatusChip label={t(`status.${statusOf(s)}`)} tone={STATUS_TONE[statusOf(s)]} /> },
            {
              key: "actions",
              header: "",
              cell: (s) =>
                AVAILABLE_SOURCES.includes(s) ? (
                  <span className="flex flex-wrap gap-1.5">
                    <button type="button" className={BTN_GHOST} onClick={focusUpload} disabled={!!view.imported} data-source-upload>
                      <FileUp size={12} aria-hidden /> {t("upload")}
                    </button>
                    <button type="button" className={BTN_GHOST} onClick={showInvalid} disabled={!current} data-source-invalid>
                      {t("viewInvalid")}
                    </button>
                  </span>
                ) : null,
            },
          ]}
          rows={FIRST_IMPORT_SOURCES}
          rowKey={(s) => s}
        />
      </SectionCard>

      <CustomerSourceCard view={view} canManageCeo={canManageCeo} onlyInvalid={onlyInvalid} setOnlyInvalid={setOnlyInvalid} />
    </div>
  );
}

function CustomerSourceCard({
  view,
  canManageCeo,
  onlyInvalid,
  setOnlyInvalid,
}: {
  view: FirstImportView;
  canManageCeo: boolean;
  onlyInvalid: boolean;
  setOnlyInvalid: (v: boolean) => void;
}) {
  const t = useTranslations("components.dataHub.import");
  const { locale } = useDataHubT();
  const issueText = useIssueText();
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const templateHref = useMemo(() => `data:text/csv;charset=utf-8,${encodeURIComponent(templateCsv())}`, []);
  const locked = !!view.imported || !view.space;

  async function upload() {
    const file = inputRef.current?.files?.[0];
    if (!file) {
      setFileError(issueText({ key: "needFile" }));
      return;
    }
    setBusy(true);
    setFileError(null);
    try {
      const fd = new FormData();
      fd.set("file", file);
      const r = await uploadFirstImport(fd);
      if (!r.ok) setFileError(issueText(r.error));
      else {
        toast.success(t("uploaded", { valid: r.totals.valid, invalid: r.totals.invalid }));
        if (inputRef.current) inputRef.current.value = "";
        router.refresh();
      }
    } catch (err) {
      setFileError(actionErrorMessage(err, issueText({ key: "unknown" })));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard
      id={UPLOAD_ID}
      title={t("customerTitle")}
      subtitle={view.space ? t("targetSpace", { name: view.space.name }) : undefined}
      action={
        <a href={templateHref} download={t("templateFileName")} className={BTN_GHOST} data-template-link>
          <Download size={12} aria-hidden /> {t("template")}
        </a>
      }
    >
      {view.imported ? (
        <ImportedNotice imported={view.imported} canManageCeo={canManageCeo} />
      ) : !view.space ? (
        <p role="alert" className="mb-3 text-[13px] text-os-danger">{issueText({ key: "noCrmSpace" })}</p>
      ) : null}
      <div
        className={cn(
          "mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-os-line p-4",
          locked ? "bg-slate-50 opacity-70" : "bg-os-input/40",
        )}
        data-upload-zone={locked ? "locked" : "open"}
      >
        {locked && <Lock size={14} aria-hidden className="text-slate-500" />}
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.csv"
          disabled={locked || busy}
          aria-label={t("chooseFile")}
          className="min-w-0 max-w-full text-[12px] file:mr-2 file:rounded-md file:border-0 file:bg-os-primary file:px-2 file:py-1 file:text-[12px] file:font-semibold file:text-white disabled:cursor-not-allowed"
        />
        <button type="button" onClick={upload} disabled={locked || busy} className={OS_ACTION_CLASS} data-upload-button>
          <FileUp size={12} aria-hidden /> {busy ? t("uploading") : t("uploadPreview")}
        </button>
        <Hint className="w-full">{t("fileHint")}</Hint>
        {fileError && (
          <p role="alert" className="w-full text-[12px] font-medium text-os-danger" data-upload-error>
            {fileError}
          </p>
        )}
      </div>
      {!view.imported &&
        view.pending.map((b, i) => (
          <PendingBatch key={b.code} batch={b} canManageCeo={canManageCeo} onlyInvalid={onlyInvalid} setOnlyInvalid={setOnlyInvalid} first={i === 0} locale={locale} />
        ))}
    </SectionCard>
  );
}

function ImportedNotice({ imported, canManageCeo }: { imported: NonNullable<FirstImportView["imported"]>; canManageCeo: boolean }) {
  const t = useTranslations("components.dataHub.import");
  const { locale } = useDataHubT();
  const issueText = useIssueText();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [blockers, setBlockers] = useState<UndoBlockerView[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function undo() {
    setBusy(true);
    setError(null);
    try {
      const r = await undoFirstImport(imported.code);
      if (r.ok) {
        toast.success(t("undone", { count: r.deleted }));
        setOpen(false);
        setBlockers([]);
        router.refresh();
      } else {
        setError(issueText(r.error));
        setBlockers(r.blockers);
        setOpen(false);
      }
    } catch (err) {
      setError(actionErrorMessage(err, issueText({ key: "unknown" })));
      setOpen(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-3 rounded-lg border border-green-200 bg-green-50 px-3 py-2" data-imported-notice>
      <p className="text-[13px] font-medium text-green-900">
        {t("importedNotice", { time: formatDateTime(imported.at, locale), name: imported.by })}
      </p>
      <p className="mt-0.5 text-[12px] text-green-800">
        {t("importedSummary", { code: imported.code, created: imported.created, invalid: imported.totals.invalid, file: imported.fileName })}
      </p>
      {canManageCeo && (
        <button type="button" className={cn(BTN_DANGER, "mt-2")} onClick={() => setOpen(true)} data-undo-batch>
          {t("undo")}
        </button>
      )}
      {error && (
        <div role="alert" className="mt-2 text-[12px] text-os-danger" data-undo-error>
          <p className="font-medium">{error}</p>
          {blockers.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {blockers.map((b) => (
                <li key={b.code}>
                  {b.code} – {b.name || "—"}: {b.detail === "edited" ? t("blockerEdited") : t("blockerLinked", { detail: b.detail })}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <FinModal
        open={open}
        title={t("undoTitle", { code: imported.code })}
        onClose={() => setOpen(false)}
        busy={busy}
        width={520}
        footer={<DhModalFooter busy={busy} onClose={() => setOpen(false)} onSave={undo} danger saveLabel={t("undo")} />}
      >
        <p className="text-[13px] text-slate-700">{t("undoBody", { created: imported.created })}</p>
      </FinModal>
    </div>
  );
}

function PendingBatch({
  batch,
  canManageCeo,
  onlyInvalid,
  setOnlyInvalid,
  first,
  locale,
}: {
  batch: FirstImportBatchView;
  canManageCeo: boolean;
  onlyInvalid: boolean;
  setOnlyInvalid: (v: boolean) => void;
  first: boolean;
  locale: ReturnType<typeof useDataHubT>["locale"];
}) {
  const t = useTranslations("components.dataHub.import");
  const issueText = useIssueText();
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const rows = onlyInvalid ? batch.entries.filter((e) => !e.valid) : batch.entries;

  async function act(kind: "confirm" | "cancel") {
    setBusy(true);
    try {
      const r = kind === "confirm" ? await confirmFirstImport(batch.code) : await cancelFirstImport(batch.code);
      if (!r.ok) toast.error(issueText(r.error));
      else {
        toast.success(kind === "confirm" && "created" in r ? t("confirmed", { created: Number(r.created) }) : t("cancelled"));
        setConfirmOpen(false);
        router.refresh();
      }
    } catch (err) {
      toast.error(actionErrorMessage(err, issueText({ key: "unknown" })));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div id={first ? "first-import-preview" : undefined} className="mb-4 min-w-0 rounded-lg border border-os-line p-3" data-pending-batch={batch.code}>
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-os-ink">
            {t("batchTitle", { code: batch.code, file: batch.fileName })} <StatusChip label={t("batchPending")} tone="yellow" />
          </p>
          <p className="text-[11px] text-slate-500">{t("batchUploaded", { time: formatDateTime(batch.uploadedAt, locale), name: batch.uploadedBy })}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-[12px] text-slate-600">
            <input type="checkbox" checked={onlyInvalid} onChange={(e) => setOnlyInvalid(e.target.checked)} />
            {t("onlyInvalid")}
          </label>
          <button type="button" className={BTN_GHOST} disabled={busy} onClick={() => act("cancel")} data-cancel-batch>
            {t("cancel")}
          </button>
          {canManageCeo ? (
            <button type="button" className={OS_ACTION_CLASS} disabled={busy || batch.totals.valid === 0} onClick={() => setConfirmOpen(true)} data-confirm-batch>
              {t("confirm")}
            </button>
          ) : (
            <StatusChip label={t("waitCeo")} tone="yellow" />
          )}
        </div>
      </div>
      <OsTable
        columns={[
          { key: "row", header: t("colRow"), cell: (e: FirstImportEntry) => <span className={cn(!e.valid && "font-semibold text-os-danger")}>{e.rowNumber}</span> },
          { key: "code", header: t("colCode"), mobile: "title", cell: (e) => <span className={cn("font-medium", !e.valid && "text-os-danger")}>{e.code || "—"}</span> },
          { key: "name", header: t("colName"), cell: (e) => <span className={cn(!e.valid && "text-os-danger")}>{e.name || "—"}</span> },
          { key: "owner", header: t("colOwner"), cell: (e) => e.owner || "—" },
          { key: "srcCol", header: t("colLeadSource"), cell: (e) => e.source || "—" },
          {
            key: "result",
            header: t("colResult"),
            mobile: "status",
            cell: (e) =>
              e.valid ? (
                <StatusChip label={t("rowValid")} tone="green" />
              ) : (
                <span className="flex flex-col gap-1 rounded-md bg-red-50 px-2 py-1 text-[12px] text-red-800" data-invalid-row={e.rowNumber}>
                  {e.reasons.map((r, i) => (
                    <span key={i} className="flex flex-wrap items-center gap-1">
                      <StatusChip label={t(`kind.${r.kind}`)} tone={REASON_TONE[r.kind]} />
                      <span>{t.has(`reason.${r.key}`) ? t(`reason.${r.key}`, r.vars ?? {}) : r.key}</span>
                    </span>
                  ))}
                </span>
              ),
          },
        ]}
        rows={rows}
        rowKey={(e) => String(e.rowNumber)}
        empty={<Hint className="py-3">{t("noInvalid")}</Hint>}
      />
      <p className="mt-2 text-[13px] font-semibold text-os-ink" data-batch-totals>
        {t("totalsLine", { valid: batch.totals.valid, invalid: batch.totals.invalid })}
      </p>
      <FinModal
        open={confirmOpen}
        title={t("confirmTitle", { code: batch.code })}
        onClose={() => setConfirmOpen(false)}
        busy={busy}
        width={520}
        footer={<DhModalFooter busy={busy} onClose={() => setConfirmOpen(false)} onSave={() => act("confirm")} saveLabel={t("confirm")} />}
      >
        <p className="text-[13px] text-slate-700">{t("confirmBody", { valid: batch.totals.valid, invalid: batch.totals.invalid })}</p>
      </FinModal>
    </div>
  );
}
