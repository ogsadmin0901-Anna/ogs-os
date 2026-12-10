"use client";

import { useId } from "react";
import { CustomSelect } from "@/components/custom-select";
import { AutoGrowTextarea } from "@/components/ui/auto-grow-textarea";
import type { Ymd } from "@/lib/calendar-time";
import type { ProjectBusinessInfo, ProjectBusinessInput, ProjectChannel, ProjectServiceCategoryRef } from "@/lib/projects/types";
import { DateRangeFields, FIELD_LABEL, isValidRange, NO_VALUE, NumberField, SelectField } from "./project-fields";
import { TEXTAREA } from "./project-ui";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Ô thông tin kinh doanh của dự án (OGS-35 PRJ-01) — dùng chung hộp Tạo / Sửa dự án: Dự án nội bộ (không gắn khách), Dịch vụ, Kênh
// (Direct / PMAX), Mục tiêu / KPI, và NMV target / Ngân sách đã duyệt / Kỳ đo — 3 ô cuối chỉ nhập khi dự án KHÔNG có deal nguồn (có
// deal thì số lấy từ deal lúc bàn giao, chỉ xem ở Tổng quan). Khách chính gắn ở hồ sơ khách (tab "Dự án & Việc").

export const KPI_MAX = 5000;

export const CHANNEL_LABEL = (t: Translate): Record<ProjectChannel, string> => ({ DIRECT: t("direct"), PMAX: "PMAX" });

export interface BusinessDraft {
  isInternal: boolean;
  serviceCategoryId: string;
  channel: "" | ProjectChannel;
  goalKpi: string;
  nmvTarget: number | null;
  approvedBudget: number | null;
  measureFrom: string;
  measureTo: string;
}

export const EMPTY_BUSINESS: BusinessDraft = {
  isInternal: false,
  serviceCategoryId: NO_VALUE,
  channel: "",
  goalKpi: "",
  nmvTarget: null,
  approvedBudget: null,
  measureFrom: "",
  measureTo: "",
};

export function businessDraftOf(isInternal: boolean, b: ProjectBusinessInfo): BusinessDraft {
  return {
    isInternal,
    serviceCategoryId: b.serviceCategory?.id ?? NO_VALUE,
    channel: b.channel ?? "",
    goalKpi: b.goalKpi ?? "",
    nmvTarget: b.nmvTarget,
    approvedBudget: b.approvedBudget,
    measureFrom: b.measureFrom ?? "",
    measureTo: b.measureTo ?? "",
  };
}

export const isBusinessDraftValid = (d: BusinessDraft): boolean => isValidRange(d.measureFrom, d.measureTo);

/**
 * Bản nháp → input gửi server. `base` = giá trị đang lưu (sửa) → chỉ gửi ô đã đổi; null (tạo mới) → gửi ô có giá trị.
 * `hasDeal` → không gửi NMV / ngân sách / kỳ đo.
 */
export function businessPatch(d: BusinessDraft, base: BusinessDraft | null, hasDeal: boolean): ProjectBusinessInput {
  const b = base ?? EMPTY_BUSINESS;
  const out: ProjectBusinessInput = {};
  if (d.isInternal !== b.isInternal) out.isInternal = d.isInternal;
  if (d.serviceCategoryId !== b.serviceCategoryId) out.serviceCategoryId = d.serviceCategoryId || null;
  if (d.channel !== b.channel) out.channel = d.channel || null;
  if (d.goalKpi.trim() !== b.goalKpi.trim()) out.goalKpi = d.goalKpi.trim() || null;
  if (hasDeal) return out;
  if (d.nmvTarget !== b.nmvTarget) out.nmvTarget = d.nmvTarget;
  if (d.approvedBudget !== b.approvedBudget) out.approvedBudget = d.approvedBudget;
  if (d.measureFrom !== b.measureFrom) out.measureFrom = (d.measureFrom || null) as Ymd | null;
  if (d.measureTo !== b.measureTo) out.measureTo = (d.measureTo || null) as Ymd | null;
  return out;
}

export function ProjectBusinessFields({
  value,
  onChange,
  serviceCategories,
  currentService,
  sourceDealCode,
  autoFocus = false,
}: {
  value: BusinessDraft;
  onChange: (next: BusinessDraft) => void;
  serviceCategories: readonly ProjectServiceCategoryRef[];
  /** Dịch vụ đang lưu (có thể đã ngừng dùng) — vẫn hiện trong ô chọn. */
  currentService?: ProjectServiceCategoryRef | null;
  /** Có deal nguồn → NMV / ngân sách / kỳ đo chỉ xem; undefined = không có deal. */
  sourceDealCode?: string | null;
  autoFocus?: boolean;
}) {
  const t = useTranslations("components.projects.projectBusinessFields");
  const internalId = useId();
  const kpiId = useId();
  const nmvId = useId();
  const budgetId = useId();
  const set = <K extends keyof BusinessDraft>(key: K, v: BusinessDraft[K]) => onChange({ ...value, [key]: v });
  const services =
    currentService && !serviceCategories.some((s) => s.id === currentService.id) ? [currentService, ...serviceCategories] : serviceCategories;
  const hasDeal = sourceDealCode !== undefined;

  return (
    <fieldset data-project-business-fields className="min-w-0 space-y-4 rounded-lg border border-slate-200 p-3">
      <legend className="px-1 text-[13px] font-semibold text-slate-800">{t("thongTinDuAn")}</legend>
      <label htmlFor={internalId} className="flex items-start gap-2 text-[13px] text-slate-800">
        <input
          id={internalId}
          type="checkbox"
          autoFocus={autoFocus}
          checked={value.isInternal}
          onChange={(e) => set("isInternal", e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-slate-300"
        />
        <span>
          {t("duAnNoiBo")} <span className="text-slate-500">{t("khongGanKhach")}</span>
        </span>
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label={t("dichVu")} hint={services.length === 0 ? t("chuaCoDanhMucDich") : undefined}>
          {(id) => (
            <CustomSelect
              size="sm"
              aria-labelledby={id}
              value={value.serviceCategoryId}
              onChange={(v) => set("serviceCategoryId", v)}
              options={[{ value: NO_VALUE, label: t("chuaChon") }, ...services.map((s) => ({ value: s.id, label: s.name }))]}
            />
          )}
        </SelectField>
        <SelectField label={t("kenh")}>
          {(id) => (
            <CustomSelect
              size="sm"
              aria-labelledby={id}
              value={value.channel}
              onChange={(v) => set("channel", v === "DIRECT" || v === "PMAX" ? v : "")}
              options={[
                { value: "", label: t("chuaChon") },
                { value: "DIRECT", label: CHANNEL_LABEL(t).DIRECT },
                { value: "PMAX", label: CHANNEL_LABEL(t).PMAX },
              ]}
            />
          )}
        </SelectField>
      </div>
      <div className="space-y-1.5">
        <label htmlFor={kpiId} className={FIELD_LABEL}>
          {t("mucTieuKPI")} <span className="font-normal text-slate-500">{t("khongBatBuoc")}</span>
        </label>
        <AutoGrowTextarea
          id={kpiId}
          minRows={2}
          maxLength={KPI_MAX}
          value={value.goalKpi}
          onChange={(e) => set("goalKpi", e.target.value)}
          placeholder={t("vDROAS41000")}
          className={TEXTAREA}
        />
      </div>
      {hasDeal ? (
        <p data-project-business-from-deal className="rounded-md bg-slate-50 px-3 py-2 text-[12px] text-slate-600">
          {t("nMVTargetNganSachVa", { value: sourceDealCode ? ` ${sourceDealCode}` : "" })}
        </p>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <label htmlFor={nmvId} className={FIELD_LABEL}>
                {t("nMVTarget")}
              </label>
              <NumberField id={nmvId} value={value.nmvTarget} onChange={(v) => set("nmvTarget", v)} suffix={t("d")} placeholder={t("chuaNhap")} />
            </div>
            <div className="min-w-0 space-y-1.5">
              <label htmlFor={budgetId} className={FIELD_LABEL}>
                {t("nganSachDaDuyet")}
              </label>
              <NumberField id={budgetId} value={value.approvedBudget} onChange={(v) => set("approvedBudget", v)} suffix={t("d")} placeholder={t("chuaNhap")} />
            </div>
          </div>
          <DateRangeFields
            label={t("kyDo")}
            start={value.measureFrom}
            end={value.measureTo}
            onStart={(v) => set("measureFrom", v)}
            onEnd={(v) => set("measureTo", v)}
          />
        </>
      )}
    </fieldset>
  );
}
