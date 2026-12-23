"use client";

import { useId } from "react";
import { Repeat } from "lucide-react";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { cn } from "@/lib/utils";
import {
  CUSTOM_EVERY_MAX,
  CUSTOM_UNITS,
  END_COUNT_MAX,
  END_KINDS,
  MONTH_DAYS,
  MONTH_DAY_LAST,
  RECURRENCE_KINDS,
  REMIND_BEFORE,
  WEEKDAYS,
  type CustomUnit,
  type EndKind,
  type RecurrenceInput,
  type RecurrenceKind,
  type RecurrenceRule,
  type RemindBefore,
} from "@/lib/recurrence/recurrence-model";

// Khối "Lặp lại & nhắc việc" của form Tạo việc (W04 — OGS-215, Mockup V6.3): ô Lặp lại; Hằng tuần → hàng chọn T2…CN (mặc định T2, chọn
// nhiều); Hằng tháng → Ngày trong tháng (1–28 / Ngày cuối tháng); Tùy chỉnh → "Mỗi {số} {ngày / tuần / tháng / năm}"; có lặp → ô Kết thúc
// (Không kết thúc · Đến ngày cụ thể · Sau số lần) + ghi chú; ô Nhắc trước luôn hiện. Máy chủ kiểm lại (normalizeRecurrence).

export interface RecurrenceDraft {
  kind: RecurrenceKind;
  weekdays: number[];
  monthDay: string;
  customEvery: string;
  customUnit: CustomUnit;
  endKind: EndKind;
  endDate: string;
  endCount: string;
  remindBefore: RemindBefore;
}

export const EMPTY_RECURRENCE: RecurrenceDraft = {
  kind: "none",
  weekdays: [1],
  monthDay: "1",
  customEvery: "1",
  customUnit: "week",
  endKind: "never",
  endDate: "",
  endCount: "3",
  remindBefore: "none",
};

/** Bản nháp → dữ liệu gửi máy chủ (Không lặp lại → undefined). */
export function recurrenceInputOf(d: RecurrenceDraft): RecurrenceInput | undefined {
  if (d.kind === "none") return undefined;
  return {
    kind: d.kind,
    ...(d.kind === "weekly" ? { weekdays: d.weekdays } : {}),
    ...(d.kind === "monthly" ? { monthDay: d.monthDay } : {}),
    ...(d.kind === "custom" ? { customEvery: Number(d.customEvery) || 0, customUnit: d.customUnit } : {}),
    endKind: d.endKind,
    ...(d.endKind === "until" ? { endDate: d.endDate || null } : {}),
    ...(d.endKind === "count" ? { endCount: Number(d.endCount) || 0 } : {}),
  };
}

/** Quy tắc đã lưu → bản nháp form (khung chi tiết việc: Sửa lặp lại). null = Không lặp lại. */
export function draftOfRule(rule: RecurrenceRule | null, remindBefore: RemindBefore): RecurrenceDraft {
  if (!rule) return { ...EMPTY_RECURRENCE, remindBefore };
  return {
    kind: rule.kind,
    weekdays: rule.weekdays.length ? rule.weekdays : [1],
    monthDay: rule.monthDay ?? EMPTY_RECURRENCE.monthDay,
    customEvery: String(rule.customEvery ?? 1),
    customUnit: rule.customUnit ?? EMPTY_RECURRENCE.customUnit,
    endKind: rule.endKind,
    endDate: rule.endDate ?? "",
    endCount: String(rule.endCount ?? EMPTY_RECURRENCE.endCount),
    remindBefore,
  };
}

/** Còn ô bắt buộc chưa nhập (khoá nút Tạo, máy chủ cũng chặn). */
export function recurrenceDraftBlocked(d: RecurrenceDraft): boolean {
  if (d.kind === "none") return false;
  if (d.kind === "weekly" && d.weekdays.length === 0) return true;
  if (d.kind === "custom" && !(Number(d.customEvery) >= 1)) return true;
  if (d.endKind === "until" && !d.endDate) return true;
  if (d.endKind === "count" && !(Number(d.endCount) >= 1)) return true;
  return false;
}

const LABEL = "mb-1.5 block text-[13px] font-semibold text-slate-900";
const INPUT =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:opacity-60";

export function QuickCreateRecurrenceFields({
  value,
  onChange,
  disabled,
}: {
  value: RecurrenceDraft;
  onChange: (next: RecurrenceDraft) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("components.quickCreate.recurrence");
  const ids = { kind: useId(), remind: useId(), monthDay: useId(), end: useId(), endDate: useId(), endCount: useId(), every: useId(), unit: useId(), weekdays: useId() };
  const set = <K extends keyof RecurrenceDraft>(key: K, v: RecurrenceDraft[K]) => onChange({ ...value, [key]: v });
  const repeating = value.kind !== "none";
  const toggleDay = (day: number) => {
    const has = value.weekdays.includes(day);
    set("weekdays", has ? value.weekdays.filter((d) => d !== day) : [...value.weekdays, day].sort((a, b) => a - b));
  };

  return (
    <section data-quick-create-recurrence className="space-y-3 rounded-lg border border-slate-200 px-3 py-3" aria-label={t("tieuDe")}>
      <p className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-800">
        <Repeat size={14} aria-hidden className="text-slate-500" />
        {t("tieuDe")}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="min-w-0">
          <span id={ids.kind} className={LABEL}>
            {t("lapLai")}
          </span>
          <CustomSelect
            aria-labelledby={ids.kind}
            value={value.kind}
            onChange={(v) => set("kind", v as RecurrenceKind)}
            options={RECURRENCE_KINDS.map((k) => ({ value: k, label: t(`kind.${k}`) }))}
            disabled={disabled}
          />
        </div>
        <div className="min-w-0">
          <span id={ids.remind} className={LABEL}>
            {t("nhacTruoc")}
          </span>
          <CustomSelect
            aria-labelledby={ids.remind}
            value={value.remindBefore}
            onChange={(v) => set("remindBefore", v as RemindBefore)}
            options={REMIND_BEFORE.map((k) => ({ value: k, label: t(`remind.${k}`) }))}
            disabled={disabled}
          />
        </div>
      </div>

      {value.kind === "weekly" && (
        <div>
          <span id={ids.weekdays} className={LABEL}>
            {t("lapVaoThu")}
          </span>
          <div role="group" aria-labelledby={ids.weekdays} className="flex flex-wrap gap-1.5">
            {WEEKDAYS.map((day) => {
              const on = value.weekdays.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleDay(day)}
                  disabled={disabled}
                  data-weekday={day}
                  className={cn(
                    "h-9 min-w-[44px] rounded-lg border px-2 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:opacity-60",
                    on ? "border-blue-500 bg-blue-50 text-blue-700" : "border-slate-200 text-slate-600 hover:border-slate-300",
                  )}
                >
                  {t(`weekday.${day}`)}
                </button>
              );
            })}
          </div>
          {value.weekdays.length === 0 && (
            <p role="alert" className="mt-1 text-[12px] font-medium text-red-700">
              {t("chonItNhatMotThu")}
            </p>
          )}
        </div>
      )}

      {value.kind === "monthly" && (
        <div className="sm:w-1/2">
          <span id={ids.monthDay} className={LABEL}>
            {t("ngayTrongThang")}
          </span>
          <CustomSelect
            aria-labelledby={ids.monthDay}
            value={value.monthDay}
            onChange={(v) => set("monthDay", v)}
            options={MONTH_DAYS.map((d) => ({ value: d, label: d === MONTH_DAY_LAST ? t("ngayCuoiThang") : d }))}
            alwaysSearchable
            disabled={disabled}
          />
        </div>
      )}

      {value.kind === "custom" && (
        <div className="flex flex-wrap items-end gap-2">
          <span className="pb-2.5 text-[13px] text-slate-700">{t("moi")}</span>
          <div className="w-24">
            <label htmlFor={ids.every} className="sr-only">
              {t("soLan")}
            </label>
            <input
              id={ids.every}
              type="number"
              min={1}
              max={CUSTOM_EVERY_MAX}
              inputMode="numeric"
              value={value.customEvery}
              onChange={(e) => set("customEvery", e.target.value)}
              disabled={disabled}
              className={INPUT}
            />
          </div>
          <div className="w-36">
            <span id={ids.unit} className="sr-only">
              {t("donVi")}
            </span>
            <CustomSelect
              aria-labelledby={ids.unit}
              value={value.customUnit}
              onChange={(v) => set("customUnit", v as CustomUnit)}
              options={CUSTOM_UNITS.map((u) => ({ value: u, label: t(`unit.${u}`) }))}
              disabled={disabled}
            />
          </div>
        </div>
      )}

      {repeating && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <span id={ids.end} className={LABEL}>
              {t("ketThuc")}
            </span>
            <CustomSelect
              aria-labelledby={ids.end}
              value={value.endKind}
              onChange={(v) => set("endKind", v as EndKind)}
              options={END_KINDS.map((k) => ({ value: k, label: t(`end.${k}`) }))}
              disabled={disabled}
            />
          </div>
          {value.endKind === "until" && (
            <div className="min-w-0">
              <label htmlFor={ids.endDate} className={LABEL}>
                {t("denNgay")}
              </label>
              <input id={ids.endDate} type="date" value={value.endDate} onChange={(e) => set("endDate", e.target.value)} disabled={disabled} className={cn(INPUT, "os-date-input")} />
            </div>
          )}
          {value.endKind === "count" && (
            <div className="min-w-0">
              <label htmlFor={ids.endCount} className={LABEL}>
                {t("soLanLap")}
              </label>
              <input
                id={ids.endCount}
                type="number"
                min={1}
                max={END_COUNT_MAX}
                inputMode="numeric"
                value={value.endCount}
                onChange={(e) => set("endCount", e.target.value)}
                disabled={disabled}
                className={INPUT}
              />
            </div>
          )}
        </div>
      )}

      {repeating && (
        <p data-recurrence-note className="rounded-md bg-slate-50 px-2.5 py-2 text-[12px] text-slate-600">
          {t("ghiChu")}
        </p>
      )}
    </section>
  );
}
