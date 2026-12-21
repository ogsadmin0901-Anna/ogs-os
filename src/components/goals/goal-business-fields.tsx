"use client";

import { useId, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { Switch } from "@/components/ui/switch";
import { MODAL_INPUT, ModalField } from "@/components/goals/goal-modal";
import { useBizT } from "@/components/ceo/biz-locale";
import {
  BIZ_DIRECTIONS,
  BIZ_SOURCES,
  BIZ_UNITS,
  formatBizValue,
  isRatioSource,
  resolveBizWrite,
  type BizExisting,
  type BizInput,
} from "@/lib/ceo/goal-business-model";
import { fillTemplate } from "@/lib/ceo/goal-business-i18n";
import type { BizFormContext, BizFormValue } from "@/lib/ceo/goal-business-types";
import { matchSearch } from "@/lib/finance/finance-format";
import { cn } from "@/lib/utils";

// Phần "Mục tiêu kinh doanh" của form Goals (OGS-78): ô bật cờ; bật thì hiện đơn vị, hướng đo, mức cần đạt, kỳ đo, nguồn số và
// ô chọn dự án (chỉ dự án người dùng xem được). Chỉ hiện với người có "Xem Tổng quan CEO" (máy chủ kiểm lại).
// Mục tiêu VND + người không có finance.view: ô mức cần đạt bị khoá ("Không có quyền xem số tiền"), máy chủ giữ mức cũ.

export const EMPTY_BIZ_FORM: BizFormValue = {
  isBusiness: false,
  unit: "",
  direction: "HIGHER_BETTER",
  target: "",
  targetHidden: false,
  estimate: "",
  estimateHidden: false,
  periodStart: "",
  periodEnd: "",
  source: "NONE",
  projectIds: [],
};

/** Giá trị form → dữ liệu gửi máy chủ. Mức đang bị ẩn và chưa nhập mới → không gửi (giữ mức cũ). */
export function bizPayload(v: BizFormValue): BizInput {
  const raw = v.target.trim();
  const targetValue = raw === "" ? (v.targetHidden ? undefined : null) : Number(raw);
  // "Ước tính năm trước" (OGS-188): trống = xoá; đang bị ẩn (VND, không có finance.view) mà không nhập → không gửi (giữ số cũ).
  const rawEstimate = v.estimate.trim();
  const priorYearEstimate = rawEstimate === "" ? (v.estimateHidden ? undefined : null) : Number(rawEstimate);
  return {
    isBusiness: v.isBusiness,
    unit: v.unit || null,
    direction: v.direction,
    ...(targetValue !== undefined ? { targetValue } : {}),
    ...(priorYearEstimate !== undefined ? { priorYearEstimate } : {}),
    periodStart: v.periodStart || null,
    periodEnd: v.periodEnd || null,
    source: v.source,
    projectIds: v.projectIds,
  };
}

/** Lỗi kiểm ngay ở form (cùng luật máy chủ — resolveBizWrite); null = hợp lệ. */
export function useBizFormError(value: BizFormValue, existing: BizExisting | null, canViewMoney: boolean): string | null {
  const { t } = useBizT();
  if (!value.isBusiness) return null;
  const r = resolveBizWrite(existing, bizPayload(value), canViewMoney);
  return r.ok ? null : t.errors[r.error];
}

export function GoalBusinessFields({
  value,
  onChange,
  ctx,
  showToggle = true,
}: {
  value: BizFormValue;
  onChange: (next: BizFormValue) => void;
  ctx: BizFormContext;
  /** false = chỉ hiện các trường (hộp sửa ở trang chi tiết có ô bật riêng). */
  showToggle?: boolean;
}) {
  const { t, locale } = useBizT();
  const uid = useId();
  const set = <K extends keyof BizFormValue>(key: K, v: BizFormValue[K]) => onChange({ ...value, [key]: v });
  const moneyLocked = value.unit === "VND" && !ctx.canViewMoney;
  const targetNumber = value.target.trim() === "" ? null : Number(value.target);
  const estimateNumber = value.estimate.trim() === "" ? null : Number(value.estimate);

  return (
    <div className="space-y-4">
      {showToggle && (
        <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
          <Switch
            checked={value.isBusiness}
            onChange={(on) => set("isBusiness", on)}
            aria-labelledby={`${uid}-toggle`}
            aria-describedby={`${uid}-toggle-hint`}
            className="mt-0.5"
          />
          <div className="min-w-0">
            <p id={`${uid}-toggle`} className="text-[13px] font-semibold text-slate-800">{t.form.toggle}</p>
            <p id={`${uid}-toggle-hint`} className="text-[12px] text-slate-500">{t.form.toggleHint}</p>
          </div>
        </div>
      )}

      {value.isBusiness && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <ModalField label={t.form.source} labelId={`${uid}-source`} hint={t.form.sourceHint}>
              <CustomSelect
                aria-labelledby={`${uid}-source`}
                value={value.source}
                onChange={(s) => {
                  const source = s as BizFormValue["source"];
                  // Gợi ý đơn vị theo nguồn (doanh thu / NMV = VND, tỷ lệ chi phí / lợi nhuận = %), chỉ khi chưa chọn đơn vị.
                  // Hướng đo gợi ý: tỷ lệ chi phí = càng thấp càng tốt (Tối đa), tỷ lệ lợi nhuận = càng cao càng tốt (Tối thiểu).
                  const unit = value.unit || (isRatioSource(source) ? "PERCENT" : source === "NONE" ? "" : "VND");
                  const direction =
                    !value.unit && isRatioSource(source) ? (source === "PROFIT_RATIO" ? "HIGHER_BETTER" : "LOWER_BETTER") : value.direction;
                  onChange({ ...value, source, unit: source === "FINANCE_REVENUE" ? "VND" : unit, direction });
                }}
                options={BIZ_SOURCES.map((s) => ({ value: s, label: t.source[s] }))}
              />
            </ModalField>
            <ModalField label={t.form.unit} labelId={`${uid}-unit`} required>
              <CustomSelect
                aria-labelledby={`${uid}-unit`}
                value={value.unit}
                placeholder="—"
                onChange={(u) =>
                  onChange({
                    ...value,
                    unit: u as BizFormValue["unit"],
                    target: value.unit === u ? value.target : "",
                    estimate: value.unit === u ? value.estimate : "",
                  })
                }
                options={BIZ_UNITS.map((u) => ({ value: u, label: t.unitLong[u] }))}
              />
            </ModalField>
            <ModalField label={t.form.direction} labelId={`${uid}-dir`}>
              <CustomSelect
                aria-labelledby={`${uid}-dir`}
                value={value.direction}
                onChange={(d) => set("direction", d as BizFormValue["direction"])}
                options={BIZ_DIRECTIONS.map((d) => ({ value: d, label: t.direction[d] }))}
              />
            </ModalField>
            <ModalField
              label={t.form.target}
              htmlFor={`${uid}-target`}
              required
              hint={
                moneyLocked
                  ? t.form.targetMoneyLocked
                  : targetNumber !== null && Number.isFinite(targetNumber) && value.unit
                    ? `= ${formatBizValue(value.unit, targetNumber, locale)}`
                    : undefined
              }
            >
              {moneyLocked ? (
                <p id={`${uid}-target`} className="flex h-9 items-center rounded-md border border-dashed border-slate-200 bg-slate-50 px-3 text-[12px] italic text-slate-500">
                  {t.noMoney}
                </p>
              ) : (
                <input
                  id={`${uid}-target`}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  value={value.target}
                  onChange={(e) => set("target", e.target.value)}
                  placeholder={t.form.targetPlaceholder}
                  className={MODAL_INPUT}
                />
              )}
            </ModalField>
            <ModalField
              label={t.form.estimate}
              htmlFor={`${uid}-estimate`}
              hint={
                moneyLocked
                  ? t.form.targetMoneyLocked
                  : estimateNumber !== null && Number.isFinite(estimateNumber) && value.unit
                    ? `= ${formatBizValue(value.unit, estimateNumber, locale)}`
                    : t.form.estimateHint
              }
            >
              {moneyLocked ? (
                <p id={`${uid}-estimate`} className="flex h-9 items-center rounded-md border border-dashed border-slate-200 bg-slate-50 px-3 text-[12px] italic text-slate-500">
                  {t.noMoney}
                </p>
              ) : (
                <input
                  id={`${uid}-estimate`}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  value={value.estimate}
                  onChange={(e) => set("estimate", e.target.value)}
                  placeholder={t.form.estimatePlaceholder}
                  className={MODAL_INPUT}
                />
              )}
            </ModalField>
            <ModalField label={t.form.periodStart} htmlFor={`${uid}-ps`} required>
              <input id={`${uid}-ps`} type="date" value={value.periodStart} onChange={(e) => set("periodStart", e.target.value)} className={MODAL_INPUT} />
            </ModalField>
            <ModalField label={t.form.periodEnd} htmlFor={`${uid}-pe`} required>
              <input id={`${uid}-pe`} type="date" value={value.periodEnd} onChange={(e) => set("periodEnd", e.target.value)} className={MODAL_INPUT} />
            </ModalField>
          </div>
          <p className="-mt-1 text-[12px] text-slate-500">{t.form.milestoneHint}</p>
          <ProjectPicker value={value.projectIds} onChange={(ids) => set("projectIds", ids)} ctx={ctx} />
        </>
      )}
    </div>
  );
}

function ProjectPicker({ value, onChange, ctx }: { value: string[]; onChange: (ids: string[]) => void; ctx: BizFormContext }) {
  const { t } = useBizT();
  const uid = useId();
  const [q, setQ] = useState("");
  const selected = useMemo(() => new Set(value), [value]);
  const options = ctx.projectOptions;
  const shown = options.filter((p) => matchSearch(q, p.name, p.code, p.spaceName));
  const toggle = (id: string) => onChange(selected.has(id) ? value.filter((x) => x !== id) : [...value, id]);

  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <p id={`${uid}-label`} className="text-[12px] font-medium text-slate-600">{t.form.projects}</p>
        {value.length > 0 && <span className="text-[11px] text-slate-500">{fillTemplate(t.form.selected, { n: value.length })}</span>}
      </div>
      {options.length === 0 ? (
        <p className="rounded-md border border-dashed border-slate-200 px-3 py-2 text-[12px] text-slate-500">{t.form.noProjects}</p>
      ) : (
        <div className="rounded-md border border-slate-200">
          <label className="flex items-center gap-2 border-b border-slate-100 px-2.5">
            <Search size={13} className="text-slate-400" aria-hidden />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t.form.projectsSearch}
              aria-label={t.form.projectsSearch}
              className="h-8 min-w-0 flex-1 bg-transparent text-[12px] outline-none placeholder:text-slate-400"
            />
          </label>
          <ul role="group" aria-labelledby={`${uid}-label`} className="max-h-44 overflow-y-auto py-1">
            {shown.map((p) => (
              <li key={p.id}>
                <label className={cn("flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-[12px] hover:bg-slate-50", selected.has(p.id) && "bg-blue-50/60")}>
                  <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} className="h-3.5 w-3.5 accent-blue-600" />
                  <span className="min-w-0 flex-1 truncate">
                    {p.code && <span className="mr-1 font-mono text-[11px] text-slate-500">{p.code}</span>}
                    <span className="text-slate-800">{p.name}</span>
                  </span>
                  <span className="shrink-0 truncate text-[11px] text-slate-400">{p.spaceName}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-[12px] text-slate-500">{t.form.projectsHint}</p>
    </div>
  );
}
