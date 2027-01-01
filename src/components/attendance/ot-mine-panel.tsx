"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { useLocale, useTranslations } from "next-intl";
import { OsTable, SectionCard, OS_INPUT_CLASS, type OsColumn } from "@/components/os/os-ui";
import { ScreenEmpty, ScreenError, ScreenLoading } from "@/components/screen-state";
import { formatWorkDate } from "@/components/attendance/attendance-today";
import {
  OT_BTN_PRIMARY,
  OT_BTN_SECONDARY,
  OtAlert,
  OtModal,
  OtStatusChip,
  formatOtHours,
  otCall,
  useOtErrorText,
  useOtTypeLabel,
} from "@/components/attendance/ot-shared";
import { OT_DESCRIPTION_MAX, OT_TYPES, otHoursOf, parseClock, type OtRequestApi, type OtType } from "@/lib/attendance/ot-model";
import { cn } from "@/lib/utils";
import { EvidenceList, EvidencePicker, type UploadedEvidence } from "@/components/attendance/attendance-evidence";

// Tab "OT của tôi" (chỉ Commercial Staff — OGS-195, W39): nút Gửi OT mở form 5 ô; bảng phiếu của tôi; phiếu Trả sửa có nút Sửa và gửi lại.
// Số giờ trên form chỉ để xem — máy chủ tính lại khi lưu (không gửi giờ lên). Lỗi (trùng giờ, kỳ khoá, chưa có Manager) hiện đúng câu
// máy chủ trả về. OGS-423: ô Bằng chứng (không bắt buộc, 0–5 ảnh / PDF) trên form + cột Bằng chứng trong bảng.

const URL = "/api/v1/attendance/ot";

interface FormState {
  ot_date: string;
  from_time: string;
  to_time: string;
  ot_type: OtType | "";
  description: string;
}

const EMPTY_FORM: FormState = { ot_date: "", from_time: "", to_time: "", ot_type: "", description: "" };

export function OtMinePanel({ today }: { today: string }) {
  const t = useTranslations("components.attendance.ot");
  const locale = useLocale();
  const typeLabel = useOtTypeLabel();
  const [items, setItems] = useState<OtRequestApi[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [editing, setEditing] = useState<OtRequestApi | "new" | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const r = await otCall<{ items: OtRequestApi[] }>(URL);
    if (r.ok) {
      setItems(r.data.items);
      setLoadFailed(false);
    } else setLoadFailed(true);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const columns: OsColumn<OtRequestApi>[] = [
    { key: "code", header: t("col.code"), mobile: "title", cell: (r) => <span className="font-semibold tabular-nums">{r.code}</span> },
    { key: "date", header: t("col.date"), cell: (r) => <span className="capitalize">{formatWorkDate(r.ot_date, locale, "short")}</span> },
    { key: "time", header: t("col.time"), cell: (r) => <span className="tabular-nums">{`${r.from_time}–${r.to_time}`}</span> },
    { key: "hours", header: t("col.hours"), cell: (r) => <span className="tabular-nums">{formatOtHours(r.hours, locale)}</span> },
    { key: "type", header: t("col.type"), cell: (r) => typeLabel(r.ot_type) },
    { key: "description", header: t("col.description"), cell: (r) => <span className="line-clamp-2 break-words">{r.description}</span> },
    { key: "status", header: t("col.status"), mobile: "status", cell: (r) => <OtStatusChip status={r.status} /> },
    {
      key: "evidence",
      header: t("col.evidence"),
      cell: (r) => (r.evidence && r.evidence.length > 0 ? <EvidenceList items={r.evidence} /> : <span className="text-slate-500">{t("empty")}</span>),
    },
    { key: "reason", header: t("col.returnReason"), cell: (r) => <span className="break-words">{r.return_reason ?? t("empty")}</span> },
    {
      key: "action",
      header: t("col.action"),
      cell: (r) =>
        r.status === "returned" ? (
          <button type="button" data-ot-resubmit={r.code} onClick={() => setEditing(r)} className={cn(OT_BTN_SECONDARY, "h-8 px-2.5 text-[12px]")}>
            {t("mine.resubmit")}
          </button>
        ) : null,
    },
  ];

  return (
    <div data-ot-panel="mine">
      <SectionCard
        title={t("mine.title")}
        subtitle={t("mine.subtitle")}
        action={
          <button type="button" data-ot-new onClick={() => setEditing("new")} className={OT_BTN_PRIMARY}>
            <Plus size={16} aria-hidden />
            {t("mine.submit")}
          </button>
        }
      >
        {items ? (
          items.length === 0 ? (
            <ScreenEmpty title={t("mine.empty")} hint={t("mine.emptyHint")} />
          ) : (
            <OsTable columns={columns} rows={items} rowKey={(r) => r.id} />
          )
        ) : loading ? (
          <ScreenLoading variant="table" rows={4} />
        ) : loadFailed ? (
          <ScreenError title={t("loadError")} onRetry={() => void load()} />
        ) : null}
      </SectionCard>

      <OtFormDialog
        key={editing === null ? "closed" : editing === "new" ? "new" : editing.id}
        target={editing}
        today={today}
        onClose={() => setEditing(null)}
        onSaved={(row, resent) => {
          setEditing(null);
          toast.success(resent ? t("mine.resent", { code: row.code }) : t("mine.sent", { code: row.code }));
          void load();
        }}
      />
    </div>
  );
}

function OtFormDialog({
  target,
  today,
  onClose,
  onSaved,
}: {
  target: OtRequestApi | "new" | null;
  today: string;
  onClose: () => void;
  onSaved: (row: OtRequestApi, resent: boolean) => void;
}) {
  const t = useTranslations("components.attendance.ot");
  const locale = useLocale();
  const typeLabel = useOtTypeLabel();
  const errorText = useOtErrorText();
  const ids = useId();
  const editingRow = target && target !== "new" ? target : null;
  const [form, setForm] = useState<FormState>(() =>
    editingRow
      ? { ot_date: editingRow.ot_date, from_time: editingRow.from_time, to_time: editingRow.to_time, ot_type: editingRow.ot_type, description: editingRow.description }
      : { ...EMPTY_FORM, ot_date: today },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [evidence, setEvidence] = useState<UploadedEvidence[]>([]);
  const [uploading, setUploading] = useState(false);

  const from = parseClock(form.from_time);
  const to = parseClock(form.to_time);
  const timeWrong = from !== null && to !== null && to <= from;
  const hours = from !== null && to !== null && to > from ? otHoursOf(from, to) : null;
  const ready = !!form.ot_date && hours !== null && form.ot_type !== "" && form.description.trim().length > 0;
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const submit = async () => {
    if (!ready || busy || uploading) return;
    setBusy(true);
    setError(null);
    const body = {
      ot_date: form.ot_date,
      from_time: form.from_time,
      to_time: form.to_time,
      ot_type: form.ot_type,
      description: form.description,
      evidence: evidence.map((e) => e.key),
    };
    const r = editingRow
      ? await otCall<OtRequestApi>(`${URL}/${encodeURIComponent(editingRow.id)}`, { method: "PATCH", body })
      : await otCall<OtRequestApi>(URL, { method: "POST", body });
    setBusy(false);
    if (r.ok) onSaved(r.data, !!editingRow);
    else setError(errorText(r));
  };

  return (
    <OtModal
      open={target !== null}
      title={editingRow ? t("form.titleEdit", { code: editingRow.code }) : t("form.titleNew")}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className={OT_BTN_SECONDARY}>
            {t("form.cancel")}
          </button>
          <button type="button" data-ot-submit onClick={() => void submit()} disabled={!ready || busy || uploading} aria-busy={busy || undefined} className={OT_BTN_PRIMARY}>
            {busy ? t("form.saving") : editingRow ? t("form.resubmit") : t("form.submit")}
          </button>
        </>
      }
    >
      {editingRow?.return_reason && (
        <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-800">
          <span className="font-semibold">{t("form.returnReason")}: </span>
          {editingRow.return_reason}
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="block min-w-0">
          <span className="mb-1 block text-[12px] font-medium text-slate-600">{t("form.date")}</span>
          <input type="date" required value={form.ot_date} onChange={(e) => set("ot_date", e.target.value)} className={OS_INPUT_CLASS} />
        </label>
        <label className="block min-w-0">
          <span className="mb-1 block text-[12px] font-medium text-slate-600">{t("form.from")}</span>
          <input type="time" required value={form.from_time} onChange={(e) => set("from_time", e.target.value)} className={OS_INPUT_CLASS} />
        </label>
        <label className="block min-w-0">
          <span className="mb-1 block text-[12px] font-medium text-slate-600">{t("form.to")}</span>
          <input
            type="time"
            required
            value={form.to_time}
            aria-invalid={timeWrong || undefined}
            onChange={(e) => set("to_time", e.target.value)}
            className={OS_INPUT_CLASS}
          />
        </label>
      </div>
      {timeWrong && <p className="text-[12px] text-os-danger">{t("form.toBeforeFrom")}</p>}

      <fieldset>
        <legend className="mb-1 block text-[12px] font-medium text-slate-600">{t("form.type")}</legend>
        <div role="radiogroup" className="flex flex-wrap gap-2">
          {OT_TYPES.map((type) => {
            const on = form.ot_type === type;
            return (
              <label
                key={type}
                className={cn(
                  "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-[13px] transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-os-accent/40",
                  on ? "border-os-accent bg-os-soft font-semibold text-os-ink" : "border-os-line bg-os-surface text-slate-700 hover:bg-os-soft",
                )}
              >
                <input type="radio" name={`${ids}-type`} value={type} checked={on} onChange={() => set("ot_type", type)} className="sr-only" />
                {typeLabel(type)}
              </label>
            );
          })}
        </div>
      </fieldset>

      <label className="block">
        <span className="mb-1 block text-[12px] font-medium text-slate-600">{t("form.description")}</span>
        <textarea
          required
          rows={3}
          maxLength={OT_DESCRIPTION_MAX}
          value={form.description}
          placeholder={t("form.descriptionPlaceholder")}
          onChange={(e) => set("description", e.target.value)}
          className={cn(OS_INPUT_CLASS, "h-auto py-2")}
        />
      </label>

      {editingRow?.evidence && editingRow.evidence.length > 0 && (
        <div>
          <span className="mb-1 block text-[12px] font-medium text-slate-600">{t("form.evidenceSent")}</span>
          <EvidenceList items={editingRow.evidence} />
        </div>
      )}
      <EvidencePicker value={evidence} onChange={setEvidence} disabled={busy} onBusyChange={setUploading} existing={editingRow?.evidence?.length ?? 0} />

      <div className="flex items-baseline justify-between rounded-lg border border-os-line px-3 py-2">
        <span className="text-[12px] text-slate-600">{t("form.hours")}</span>
        <span className="text-right">
          <span data-ot-hours className="text-[16px] font-semibold tabular-nums text-os-ink">
            {hours === null ? t("empty") : formatOtHours(hours, locale)}
          </span>
          <span className="block text-[11px] text-slate-500">{t("form.hoursHint")}</span>
        </span>
      </div>

      {error && <OtAlert>{error}</OtAlert>}
    </OtModal>
  );
}
