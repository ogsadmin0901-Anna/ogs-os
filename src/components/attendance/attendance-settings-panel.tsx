"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Pencil, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useLocale, useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { OsTable, SectionCard, StatusChip, OS_INPUT_CLASS, type OsColumn } from "@/components/os/os-ui";
import { ScreenError, ScreenLoading } from "@/components/screen-state";
import { OT_BTN_PRIMARY, OT_BTN_SECONDARY, OtAlert, OtModal, otCall, useOtErrorText } from "@/components/attendance/ot-shared";
import { weekdayShort } from "@/lib/calendar-time";
import { localizeActionText } from "@/lib/action-error";
import { cn } from "@/lib/utils";
import { clampStartYear, selectableYears } from "@/lib/company-start";
import {
  GRACE_MINUTES_MAX,
  ANNUAL_LEAVE_MAX,
  HOLIDAY_NAME_MAX,
  HOLIDAY_NOTE_MAX,
  ISO_WEEKDAYS,
  RULES_MSG,
  formatShiftClock,
  isoWeekdayOfYmd,
  parseHolidayInput,
  parseSettingsInput,
  parseShiftClock,
  type AttendanceSettingsApi,
  type HolidayApi,
  type HolidayStatus,
  type HolidayYearApi,
} from "@/lib/attendance/attendance-rules-model";

// Tab "Cài đặt chấm công" của trang Chấm công & OT (OGS-246) — cạnh tab Báo cáo; ai xem được Báo cáo thì xem được tab này. CEO, Nhân sự,
// Tài chính & Nhân sự sửa được (máy chủ cũng chặn lệnh ghi — /api/v1/attendance/settings, /api/v1/attendance/holidays); người khác chỉ xem.
//  - Khối Quy tắc: thứ làm việc trong tuần, giờ vào ca, giờ ra ca (OGS-423 — mặc định 18:00, OUT trước giờ này là Về sớm), số phút trễ,
//    phép năm → Lưu. Lưu lỗi: hiện thông báo, giữ nguyên chữ đã nhập.
//  - Khối Ngày nghỉ lễ: lọc năm, bảng Ngày · Tên · Trạng thái · Ghi chú (thêm / sửa / xoá). Chưa xác nhận = nhãn vàng (không trừ công
//    chuẩn). Dưới bảng: "Công chuẩn tháng MM/YYYY = N" (chỉ đọc) để Nhân sự đối chiếu.
//  - OGS-423: khối Quy tắc OT chỉ để xem — 3 loại ngày (ngày thường, T7 CN, lễ), duyệt 3 cấp, không có tiền.

const SETTINGS_URL = "/api/v1/attendance/settings";
const HOLIDAYS_URL = "/api/v1/attendance/holidays";

interface RulesForm {
  work_weekdays: number[];
  shift_start: string;
  shift_end: string;
  late_grace_minutes: string;
  annual_leave_days: string;
}

const formOf = (s: AttendanceSettingsApi): RulesForm => ({
  work_weekdays: [...s.work_weekdays],
  shift_start: s.shift_start,
  // API cũ chưa có giờ ra ca → 18:00.
  shift_end: s.shift_end ?? "18:00",
  late_grace_minutes: String(s.late_grace_minutes),
  annual_leave_days: String(s.annual_leave_days),
});

/** Thứ ISO (1 = T2 … 7 = CN) → chữ ngắn theo ngôn ngữ. */
const isoDayLabel = (iso: number, locale: string) => weekdayShort(iso % 7, locale === "en" ? "en" : "vi");

/** "2027-02-04" → "04/02/2027 (T5)". */
function formatHolidayDate(ymd: string, locale: string): string {
  return `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)} (${isoDayLabel(isoWeekdayOfYmd(ymd), locale)})`;
}

export function AttendanceSettingsPanel({ currentYear }: { currentYear: number }) {
  return (
    <div data-attendance-settings>
      <RulesSection />
      <OtRulesSection />
      <HolidaySection currentYear={currentYear} />
    </div>
  );
}

// ---------- Quy tắc chung ----------

function RulesSection() {
  const t = useTranslations("components.attendance.settings");
  const locale = useLocale();
  const errorText = useOtErrorText();
  const ids = useId();
  const [data, setData] = useState<AttendanceSettingsApi | null>(null);
  const [form, setForm] = useState<RulesForm | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadFailed(false);
    const r = await otCall<AttendanceSettingsApi>(SETTINGS_URL);
    if (r.ok) {
      setData(r.data);
      setForm(formOf(r.data));
    } else setLoadFailed(true);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const canEdit = data?.can_edit ?? false;
  const toggleDay = (iso: number) =>
    setForm((f) =>
      f ? { ...f, work_weekdays: f.work_weekdays.includes(iso) ? f.work_weekdays.filter((d) => d !== iso) : [...f.work_weekdays, iso].sort((a, b) => a - b) } : f,
    );

  const save = async () => {
    if (!form || saving) return;
    const parsed = parseSettingsInput(form);
    if (!parsed.ok) {
      setError(localizeActionText(parsed.message));
      return;
    }
    setSaving(true);
    setError(null);
    const r = await otCall<AttendanceSettingsApi>(SETTINGS_URL, {
      method: "PUT",
      body: {
        work_weekdays: parsed.value.workWeekdays,
        shift_start: formatShiftClock(parsed.value.shiftStartMin),
        shift_end: parsed.value.shiftEndMin === undefined ? undefined : formatShiftClock(parsed.value.shiftEndMin),
        late_grace_minutes: parsed.value.graceMinutes,
        annual_leave_days: parsed.value.annualLeaveDays,
      },
    });
    setSaving(false);
    // Lỗi: giữ nguyên chữ đã nhập, chỉ hiện thông báo.
    if (!r.ok) {
      setError(errorText(r));
      return;
    }
    setData(r.data);
    setForm(formOf(r.data));
    toast.success(t("rules.saved"));
    window.dispatchEvent(new Event(RULES_SAVED_EVENT));
  };

  const shiftMin = form ? parseShiftClock(form.shift_start) : null;
  const grace = form && /^\d+$/.test(form.late_grace_minutes.trim()) ? Number(form.late_grace_minutes) : null;
  const lateAfter = shiftMin !== null && grace !== null && shiftMin + grace < 24 * 60 ? formatShiftClock(shiftMin + grace) : null;

  return (
    <SectionCard title={t("rules.title")} subtitle={canEdit ? t("rules.subtitle") : t("readOnly")}>
      {form && data ? (
        <div data-attendance-rules className="space-y-4">
          <fieldset disabled={!canEdit || saving}>
            <legend className="mb-1 block text-[12px] font-medium text-slate-600">{t("rules.workdays")}</legend>
            <div className="flex flex-wrap gap-2">
              {ISO_WEEKDAYS.map((iso) => {
                const on = form.work_weekdays.includes(iso);
                return (
                  <label
                    key={iso}
                    className={cn(
                      "inline-flex h-8 min-w-11 cursor-pointer items-center justify-center rounded-lg border px-3 text-[13px] transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-os-accent/40 has-[:disabled]:cursor-not-allowed",
                      on ? "border-os-accent bg-os-soft font-semibold text-os-ink" : "border-os-line bg-os-surface text-slate-700 hover:bg-os-soft",
                    )}
                  >
                    <input type="checkbox" data-workday={iso} checked={on} onChange={() => toggleDay(iso)} className="sr-only" />
                    {isoDayLabel(iso, locale)}
                  </label>
                );
              })}
            </div>
            <p className="mt-1 text-[12px] text-slate-500">{t("rules.workdaysHint")}</p>
          </fieldset>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <label className="block min-w-0" htmlFor={`${ids}-shift`}>
              <span className="mb-1 block text-[12px] font-medium text-slate-600">{t("rules.shiftStart")}</span>
              <input
                id={`${ids}-shift`}
                type="time"
                required
                disabled={!canEdit || saving}
                value={form.shift_start}
                onChange={(e) => setForm({ ...form, shift_start: e.target.value })}
                className={OS_INPUT_CLASS}
              />
            </label>
            <label className="block min-w-0" htmlFor={`${ids}-shift-end`}>
              <span className="mb-1 block text-[12px] font-medium text-slate-600">{t("rules.shiftEnd")}</span>
              <input
                id={`${ids}-shift-end`}
                type="time"
                required
                disabled={!canEdit || saving}
                value={form.shift_end}
                onChange={(e) => setForm({ ...form, shift_end: e.target.value })}
                className={OS_INPUT_CLASS}
              />
            </label>
            <label className="block min-w-0" htmlFor={`${ids}-grace`}>
              <span className="mb-1 block text-[12px] font-medium text-slate-600">{t("rules.grace")}</span>
              <input
                id={`${ids}-grace`}
                type="number"
                inputMode="numeric"
                min={0}
                max={GRACE_MINUTES_MAX}
                step={1}
                disabled={!canEdit || saving}
                value={form.late_grace_minutes}
                onChange={(e) => setForm({ ...form, late_grace_minutes: e.target.value })}
                className={OS_INPUT_CLASS}
              />
            </label>
            <label className="block min-w-0" htmlFor={`${ids}-leave`}>
              <span className="mb-1 block text-[12px] font-medium text-slate-600">{t("rules.annualLeave")}</span>
              <input
                id={`${ids}-leave`}
                type="number"
                inputMode="numeric"
                min={0}
                max={ANNUAL_LEAVE_MAX}
                step={1}
                disabled={!canEdit || saving}
                value={form.annual_leave_days}
                onChange={(e) => setForm({ ...form, annual_leave_days: e.target.value })}
                className={OS_INPUT_CLASS}
              />
            </label>
          </div>
          <ul className="space-y-0.5 text-[12px] text-slate-500">
            {lateAfter && <li data-late-after>{t("rules.lateHint", { time: lateAfter })}</li>}
            {form.shift_end && <li data-early-before>{t("rules.earlyHint", { time: form.shift_end })}</li>}
            <li>{t("rules.annualLeaveHint")}</li>
            {!data.saved && <li>{t("rules.notSaved")}</li>}
          </ul>

          {error && <OtAlert>{error}</OtAlert>}
          {canEdit && (
            <div className="flex justify-end">
              <button type="button" data-rules-save onClick={() => void save()} disabled={saving} aria-busy={saving || undefined} className={OT_BTN_PRIMARY}>
                <Save size={16} aria-hidden />
                {saving ? t("saving") : t("save")}
              </button>
            </div>
          )}
        </div>
      ) : loadFailed ? (
        <ScreenError title={t("loadError")} onRetry={() => void load()} />
      ) : (
        <ScreenLoading rows={3} />
      )}
    </SectionCard>
  );
}

// ---------- Quy tắc OT (chỉ xem — OGS-423) ----------

function OtRulesSection() {
  const t = useTranslations("components.attendance.settings");
  const types = ["weekday", "weekend", "holiday"] as const;
  return (
    <SectionCard title={t("otRules.title")} subtitle={t("otRules.subtitle")}>
      <div data-ot-rules className="space-y-3">
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {types.map((type) => (
            <li key={type} className="min-w-0 rounded-lg border border-os-line px-3 py-2">
              <p className="text-[13px] font-semibold text-os-ink">{t(`otRules.type.${type}`)}</p>
              <p className="mt-0.5 text-[12px] text-slate-600">{t(`otRules.typeHint.${type}`)}</p>
            </li>
          ))}
        </ul>
        <ul className="list-disc space-y-0.5 pl-5 text-[12px] text-slate-600">
          <li>{t("otRules.flow")}</li>
          <li>{t("otRules.hours")}</li>
          <li>{t("otRules.noMoney")}</li>
        </ul>
      </div>
    </SectionCard>
  );
}

/** Lưu quy tắc xong → khối Ngày nghỉ lễ tải lại dòng công chuẩn từng tháng. */
const RULES_SAVED_EVENT = "ogs:attendance-rules-saved";

// ---------- Ngày nghỉ lễ ----------

type HolidayTarget = { mode: "new" } | { mode: "edit"; row: HolidayApi };

function HolidaySection({ currentYear }: { currentYear: number }) {
  const t = useTranslations("components.attendance.settings");
  const locale = useLocale();
  const errorText = useOtErrorText();
  const [year, setYear] = useState(() => clampStartYear(currentYear));
  const [data, setData] = useState<HolidayYearApi | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [target, setTarget] = useState<HolidayTarget | null>(null);
  const [deleting, setDeleting] = useState<HolidayApi | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setLoading(true);
    const r = await otCall<HolidayYearApi>(`${HOLIDAYS_URL}?year=${year}`);
    if (mine !== seq.current) return;
    if (r.ok) {
      setData(r.data);
      setLoadFailed(false);
    } else setLoadFailed(true);
    setLoading(false);
  }, [year]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onSaved = () => void load();
    window.addEventListener(RULES_SAVED_EVENT, onSaved);
    return () => window.removeEventListener(RULES_SAVED_EVENT, onSaved);
  }, [load]);

  const view = data && data.year === year ? data : null;
  const canEdit = view?.can_edit ?? false;

  const remove = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    setActionError(null);
    const r = await otCall<{ id: string }>(`${HOLIDAYS_URL}/${encodeURIComponent(deleting.id)}`, { method: "DELETE" });
    setDeleteBusy(false);
    setDeleting(null);
    if (!r.ok) {
      setActionError(errorText(r));
      return;
    }
    toast.success(t("holidays.deleted"));
    await load();
  };

  const statusChip = (s: HolidayStatus) => (
    <span data-holiday-status={s}>
      <StatusChip label={t(`holidays.status.${s}`)} tone={s === "confirmed" ? "green" : "yellow"} />
    </span>
  );

  const columns: OsColumn<HolidayApi>[] = [
    {
      key: "date",
      header: t("holidays.col.date"),
      cell: (r) => <span className="whitespace-nowrap tabular-nums">{r.date ? formatHolidayDate(r.date, locale) : t("holidays.noDate")}</span>,
    },
    { key: "name", header: t("holidays.col.name"), mobile: "title", cell: (r) => r.name },
    { key: "status", header: t("holidays.col.status"), mobile: "status", cell: (r) => statusChip(r.status) },
    { key: "note", header: t("holidays.col.note"), cell: (r) => <span className="text-slate-600">{r.note ?? ""}</span> },
    ...(canEdit
      ? [
          {
            key: "actions",
            header: "",
            className: "w-24 text-right",
            cell: (r: HolidayApi) => (
              <span className="inline-flex gap-1">
                <button
                  type="button"
                  aria-label={t("holidays.edit", { name: r.name })}
                  title={t("holidays.edit", { name: r.name })}
                  onClick={() => setTarget({ mode: "edit", row: r })}
                  className="inline-flex size-8 items-center justify-center rounded-lg text-slate-600 hover:bg-os-soft"
                >
                  <Pencil size={15} aria-hidden />
                </button>
                <button
                  type="button"
                  aria-label={t("holidays.delete", { name: r.name })}
                  title={t("holidays.delete", { name: r.name })}
                  onClick={() => setDeleting(r)}
                  className="inline-flex size-8 items-center justify-center rounded-lg text-slate-600 hover:bg-rose-50 hover:text-rose-700"
                >
                  <Trash2 size={15} aria-hidden />
                </button>
              </span>
            ),
          } satisfies OsColumn<HolidayApi>,
        ]
      : []),
  ];

  const years = view?.years ?? selectableYears([currentYear - 1, currentYear, currentYear + 1]);

  return (
    <SectionCard
      title={t("holidays.title")}
      subtitle={t("holidays.subtitle")}
      action={
        <>
          <CustomSelect
            variant="filter"
            size="sm"
            label={t("holidays.year")}
            aria-label={t("holidays.year")}
            allValue="__none__"
            value={String(year)}
            onChange={(v) => setYear(Number(v))}
            options={years.map((y) => ({ value: String(y), label: String(y) }))}
          />
          {canEdit && (
            <button type="button" data-holiday-add onClick={() => setTarget({ mode: "new" })} className={OT_BTN_SECONDARY}>
              <Plus size={16} aria-hidden />
              {t("holidays.add")}
            </button>
          )}
        </>
      }
    >
      {actionError && (
        <div className="mb-3">
          <OtAlert>{actionError}</OtAlert>
        </div>
      )}
      {view ? (
        <>
          <OsTable
            columns={columns}
            rows={view.items}
            rowKey={(r) => r.id}
            empty={<p className="py-6 text-center text-[13px] text-slate-600">{t("holidays.empty", { year })}</p>}
          />
          <div data-std-months className="mt-4 rounded-lg border border-os-line px-3 py-2">
            <p className="mb-1 text-[12px] font-medium text-slate-600">{t("holidays.monthsTitle")}</p>
            <ul className="grid grid-cols-1 gap-x-6 gap-y-0.5 text-[13px] tabular-nums text-os-ink sm:grid-cols-2 lg:grid-cols-3">
              {view.months.map((m) => (
                <li key={m.period} data-std-month={m.period}>
                  {t("holidays.monthLine", { month: `${m.period.slice(5, 7)}/${m.period.slice(0, 4)}`, days: m.days })}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-[12px] text-slate-500">{t("holidays.monthsHint")}</p>
          </div>
        </>
      ) : loading ? (
        <ScreenLoading variant="table" rows={5} />
      ) : loadFailed ? (
        <ScreenError title={t("loadError")} onRetry={() => void load()} />
      ) : null}

      <HolidayDialog
        key={target ? (target.mode === "edit" ? target.row.id : "new") : "closed"}
        target={target}
        year={year}
        onClose={() => setTarget(null)}
        onSaved={(row) => {
          setTarget(null);
          toast.success(t("holidays.saved"));
          // OGS-286: ngày lễ lưu vào năm trước 2026 → ô Năm không có năm đó, ở lại năm đang xem.
          const nextYear = clampStartYear(row.year);
          if (nextYear !== year) setYear(nextYear);
          else void load();
        }}
      />
      <ConfirmDialog
        open={deleting !== null}
        title={t("holidays.deleteTitle")}
        description={deleting ? t("holidays.deleteDescription", { name: deleting.name }) : ""}
        confirmLabel={t("holidays.deleteConfirm")}
        busy={deleteBusy}
        busyLabel={t("saving")}
        variant="danger"
        onConfirm={() => void remove()}
        onCancel={() => setDeleting(null)}
      />
    </SectionCard>
  );
}

interface HolidayForm {
  date: string;
  name: string;
  status: HolidayStatus;
  note: string;
}

function HolidayDialog({
  target,
  year,
  onClose,
  onSaved,
}: {
  target: HolidayTarget | null;
  year: number;
  onClose: () => void;
  onSaved: (row: HolidayApi) => void;
}) {
  const t = useTranslations("components.attendance.settings");
  const errorText = useOtErrorText();
  const ids = useId();
  const editing = target?.mode === "edit" ? target.row : null;
  const [form, setForm] = useState<HolidayForm>(() =>
    editing ? { date: editing.date ?? "", name: editing.name, status: editing.status, note: editing.note ?? "" } : { date: "", name: "", status: "confirmed", note: "" },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  const set = <K extends keyof HolidayForm>(key: K, value: HolidayForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const body = { ...form, date: form.date || null, year: editing?.year ?? year };
  const check = parseHolidayInput(body);
  const fieldError = (field: "date" | "name") => (!check.ok && check.field === field ? localizeActionText(check.message) : null);
  // Đã xác nhận mà trống ngày → báo ngay tại ô Ngày (không chờ bấm Lưu).
  const dateError = form.status === "confirmed" && !form.date ? localizeActionText(RULES_MSG.holidayDateRequired) : touched ? fieldError("date") : null;
  const nameError = touched ? fieldError("name") : null;

  const submit = async () => {
    if (busy) return;
    setTouched(true);
    if (!check.ok) return;
    setBusy(true);
    setError(null);
    const r = editing
      ? await otCall<HolidayApi>(`${HOLIDAYS_URL}/${encodeURIComponent(editing.id)}`, { method: "PATCH", body })
      : await otCall<HolidayApi>(HOLIDAYS_URL, { method: "POST", body });
    setBusy(false);
    if (r.ok) onSaved(r.data);
    else setError(errorText(r));
  };

  return (
    <OtModal
      open={target !== null}
      title={editing ? t("holidays.titleEdit") : t("holidays.titleNew", { year })}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className={OT_BTN_SECONDARY}>
            {t("cancel")}
          </button>
          <button type="button" data-holiday-save onClick={() => void submit()} disabled={busy} aria-busy={busy || undefined} className={OT_BTN_PRIMARY}>
            {busy ? t("saving") : t("save")}
          </button>
        </>
      }
    >
      <fieldset>
        <legend className="mb-1 block text-[12px] font-medium text-slate-600">{t("holidays.col.status")}</legend>
        <div role="radiogroup" className="flex flex-wrap gap-2">
          {(["confirmed", "unconfirmed"] as const).map((s) => {
            const on = form.status === s;
            return (
              <label
                key={s}
                className={cn(
                  "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-[13px] transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-os-accent/40",
                  on ? "border-os-accent bg-os-soft font-semibold text-os-ink" : "border-os-line bg-os-surface text-slate-700 hover:bg-os-soft",
                )}
              >
                <input type="radio" name={`${ids}-status`} value={s} checked={on} onChange={() => set("status", s)} className="sr-only" />
                {t(`holidays.status.${s}`)}
              </label>
            );
          })}
        </div>
        <p className="mt-1 text-[12px] text-slate-500">{t(`holidays.statusHint.${form.status}`)}</p>
      </fieldset>
      <label className="block min-w-0" htmlFor={`${ids}-date`}>
        <span className="mb-1 block text-[12px] font-medium text-slate-600">{t("holidays.col.date")}</span>
        <input
          id={`${ids}-date`}
          type="date"
          value={form.date}
          aria-invalid={dateError ? true : undefined}
          aria-describedby={dateError ? `${ids}-date-error` : undefined}
          onChange={(e) => set("date", e.target.value)}
          className={cn(OS_INPUT_CLASS, dateError && "border-os-danger")}
        />
        {dateError ? (
          <span id={`${ids}-date-error`} data-holiday-date-error className="mt-1 block text-[12px] text-os-danger">
            {dateError}
          </span>
        ) : (
          form.status === "unconfirmed" && <span className="mt-1 block text-[12px] text-slate-500">{t("holidays.dateOptional")}</span>
        )}
      </label>
      <label className="block min-w-0" htmlFor={`${ids}-name`}>
        <span className="mb-1 block text-[12px] font-medium text-slate-600">{t("holidays.col.name")}</span>
        <input
          id={`${ids}-name`}
          type="text"
          required
          maxLength={HOLIDAY_NAME_MAX}
          value={form.name}
          aria-invalid={nameError ? true : undefined}
          onChange={(e) => set("name", e.target.value)}
          className={cn(OS_INPUT_CLASS, nameError && "border-os-danger")}
        />
        {nameError && <span className="mt-1 block text-[12px] text-os-danger">{nameError}</span>}
      </label>
      <label className="block min-w-0" htmlFor={`${ids}-note`}>
        <span className="mb-1 block text-[12px] font-medium text-slate-600">{t("holidays.col.note")}</span>
        <textarea
          id={`${ids}-note`}
          rows={2}
          maxLength={HOLIDAY_NOTE_MAX}
          value={form.note}
          onChange={(e) => set("note", e.target.value)}
          className={cn(OS_INPUT_CLASS, "h-auto py-2")}
        />
      </label>
      {error && <OtAlert>{error}</OtAlert>}
    </OtModal>
  );
}
