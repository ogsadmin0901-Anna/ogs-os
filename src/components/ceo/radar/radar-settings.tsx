"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { DmyDatePicker } from "@/components/ui/dmy-date-picker";
import {
  RADAR_ROLE_KEYS,
  RADAR_YEARS,
  settingsInputOf,
  type RadarInsurance,
  type RadarRoleKey,
  type RadarSettingsInput,
  type RadarView,
} from "@/lib/ceo/radar-model";
import { RADAR_CARD, RadarCollapsible } from "@/components/ceo/radar/radar-ui";
import { SliderField } from "@/components/ceo/radar/radar-slider-field";
import { nextEffectiveFrom, radarSettingsDirty, withInsurance, withMapping, withPatch, withTarget } from "@/components/ceo/radar/radar-settings-model";

// Mục "Cài đặt Radar" ngay trên màn (OGS-303): target từng năm, biên LN mục tiêu, budget nhân sự %, ngưỡng Tier, tham số BH / trần /
// công đoàn / tháng 13 (+ nguồn, ngày hiệu lực), ghép vai Radar với Cấp bậc / Chức danh HR. Mọi thông số số có thanh kéo + ô nhập.
// Lưu: PUT /api/v1/ceo/radar/settings kèm phiên bản lúc mở; đang lưu thì khoá nút (không gửi 2 lần); 409 → "Đã có người sửa, tải lại".

/** Mã lỗi → khoá chữ settings.<mã>. */
type ErrorCode = "invalid" | "forbidden" | "error";
const ERR_INVALID: ErrorCode = "invalid"; // i18n-ignore — mã lỗi
const ERR_FORBIDDEN: ErrorCode = "forbidden"; // i18n-ignore — mã lỗi
const ERR_OTHER: ErrorCode = "error"; // i18n-ignore — mã lỗi

type SaveState = { kind: "idle" } | { kind: "saving" } | { kind: "conflict" } | { kind: "error"; code: ErrorCode };

const BILLION = 1_000_000_000;

export function RadarSettingsPanel({ view, onSaved, onReload }: { view: RadarView; onSaved: () => void; onReload: () => void }) {
  const t = useTranslations("components.ceo.radar.settings");
  // Bản đã lưu: lấy từ màn; Lưu xong thì là bản vừa gửi (cờ "chưa lưu" tắt ngay, không đợi tải lại màn).
  const [justSaved, setJustSaved] = useState<RadarSettingsInput | null>(null);
  const initial = justSaved ?? settingsInputOf(view.settings);
  const [draft, setDraft] = useState<RadarSettingsInput>(initial);
  const [state, setState] = useState<SaveState>({ kind: "idle" });
  // OGS-308: so sau chuẩn hoá, chỉ thông số sửa được (radar-settings-model.ts) — mở màn chưa chạm gì thì không "chưa lưu".
  const dirty = radarSettingsDirty(initial, draft);
  const saving = state.kind === "saving";

  const patch = (p: Partial<RadarSettingsInput>) => setDraft((d) => withPatch(d, p));
  const patchIns = (p: Partial<RadarInsurance>) => setDraft((d) => withInsurance(d, p));
  const setTarget = (year: number, v: number | null) => setDraft((d) => withTarget(d, year, v));
  const setMapping = (role: RadarRoleKey, field: "levelId" | "jobTitleId", v: string) => setDraft((d) => withMapping(d, role, field, v));

  async function save() {
    if (saving || !dirty) return;
    if (draft.tierThresholds.A < draft.tierThresholds.B) {
      setState({ kind: "error", code: ERR_INVALID });
      return;
    }
    setState({ kind: "saving" });
    try {
      const res = await fetch("/api/v1/ceo/radar/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, version: view.settings.version }),
      });
      if (res.ok) {
        setJustSaved(draft);
        setState({ kind: "idle" });
        toast.success(t("saved"));
        onSaved();
        return;
      }
      if (res.status === 409) setState({ kind: "conflict" });
      else setState({ kind: "error", code: res.status === 400 ? ERR_INVALID : res.status === 403 ? ERR_FORBIDDEN : ERR_OTHER });
    } catch {
      setState({ kind: "error", code: ERR_OTHER });
    }
  }

  const levelOptions = [{ value: "", label: t("none") }, ...view.lookups.levels.map((l) => ({ value: l.id, label: l.name }))];
  const titleOptions = [{ value: "", label: t("none") }, ...view.lookups.jobTitles.map((l) => ({ value: l.id, label: l.name }))];
  const ins = draft.insurance;

  return (
    <RadarCollapsible title={t("title")} aside={dirty ? <span className="text-[11px] font-medium text-amber-200">{t("dirty")}</span> : undefined}>
      <p className="mb-4 text-[12px] text-[#9fb8a3]">{t("desc")}</p>
      <fieldset disabled={saving} className="space-y-5">
        <div className={RADAR_CARD}>
          <h4 className="mb-3 text-[13px] font-semibold text-[#e6f2df]">{t("targets")}</h4>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {RADAR_YEARS.map((y) => (
              <SliderField
                key={y}
                label={t("targetYear", { year: y })}
                kind="money"
                nullable
                min={0}
                max={50 * BILLION}
                step={100_000_000}
                value={typeof draft.targets[String(y)] === "number" ? draft.targets[String(y)] : null}
                onChange={(v) => setTarget(y, v)}
              />
            ))}
          </div>
        </div>

        <div className={RADAR_CARD}>
          <h4 className="mb-3 text-[13px] font-semibold text-[#e6f2df]">{t("goals")}</h4>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <SliderField label={t("profitMargin")} kind="percent" min={0} max={100} step={0.5} value={draft.profitMarginTarget} onChange={(v) => patch({ profitMarginTarget: v ?? 0 })} />
            <SliderField label={t("hcBudget")} kind="percent" min={0} max={100} step={0.5} value={draft.headcountBudgetPct} onChange={(v) => patch({ headcountBudgetPct: v ?? 0 })} />
            <SliderField
              label={t("tierA")}
              kind="money"
              min={0}
              max={BILLION}
              step={5_000_000}
              value={draft.tierThresholds.A}
              onChange={(v) => setDraft((d) => withPatch(d, { tierThresholds: { ...d.tierThresholds, A: v ?? 0 } }))}
            />
            <SliderField
              label={t("tierB")}
              kind="money"
              min={0}
              max={BILLION}
              step={5_000_000}
              value={draft.tierThresholds.B}
              onChange={(v) => setDraft((d) => withPatch(d, { tierThresholds: { ...d.tierThresholds, B: v ?? 0 } }))}
            />
          </div>
        </div>

        <div className={RADAR_CARD}>
          <h4 className="mb-1 text-[13px] font-semibold text-[#e6f2df]">{t("insuranceTitle")}</h4>
          <p className="mb-3 text-[12px] text-[#9fb8a3]">{t("insuranceNote")}</p>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <SliderField label={t("bhxh")} kind="percent" min={0} max={40} step={0.1} value={ins.bhxhBhytTnld} onChange={(v) => patchIns({ bhxhBhytTnld: v ?? 0 })} />
            <SliderField label={t("capBhxh")} kind="money" min={0} max={200_000_000} step={100_000} value={ins.capBhxhBhyt} onChange={(v) => patchIns({ capBhxhBhyt: v ?? 0 })} />
            <SliderField label={t("bhtn")} kind="percent" min={0} max={5} step={0.1} value={ins.bhtn} onChange={(v) => patchIns({ bhtn: v ?? 0 })} />
            <SliderField label={t("capBhtn")} kind="money" min={0} max={300_000_000} step={100_000} value={ins.capBhtn} onChange={(v) => patchIns({ capBhtn: v ?? 0 })} />
            <SliderField label={t("union")} kind="percent" min={0} max={10} step={0.1} value={ins.unionOther} onChange={(v) => patchIns({ unionOther: v ?? 0 })} />
            <SliderField label={t("month13")} kind="number" min={0} max={3} step={0.5} value={ins.month13} onChange={(v) => patchIns({ month13: v ?? 0 })} />
            <label className="block min-w-0">
              <span className="mb-1 block text-[12px] font-medium text-[#b9cdb9]">{t("source")}</span>
              <input
                type="text"
                autoComplete="off"
                value={ins.source}
                maxLength={300}
                onChange={(e) => patchIns({ source: e.target.value })}
                className="h-10 w-full rounded-lg border border-[#3d5a44] bg-[#152218] px-3 text-[14px] text-[#e6f2df] focus:border-[#c5f27a] focus:outline-none"
              />
            </label>
            <div className="min-w-0">
              <span className="mb-1 block text-[12px] font-medium text-[#b9cdb9]">{t("effectiveFrom")}</span>
              <DmyDatePicker
                value={ins.effectiveFrom}
                onChange={(v) => patchIns({ effectiveFrom: nextEffectiveFrom(ins.effectiveFrom, v) })}
                placeholder={t("datePlaceholder")}
                clearLabel={t("clearDate")}
              />
            </div>
          </div>
        </div>

        <div className={RADAR_CARD}>
          <h4 className="mb-3 text-[13px] font-semibold text-[#e6f2df]">{t("mappingTitle")}</h4>
          <ul className="space-y-3">
            {RADAR_ROLE_KEYS.map((role) => (
              <li key={role} className="grid grid-cols-1 items-center gap-2 md:grid-cols-[180px_1fr_1fr]">
                <span className="text-[13px] font-medium text-[#e6f2df]">{t(`role.${role}`)}</span>
                <div className="grid grid-cols-2 gap-2 md:contents">
                  <CustomSelect
                    size="sm"
                    aria-label={`${t(`role.${role}`)} — ${t("level")}`}
                    value={draft.roleMapping[role].levelId ?? ""}
                    onChange={(v) => setMapping(role, "levelId", v)}
                    options={levelOptions}
                  />
                  <CustomSelect
                    size="sm"
                    aria-label={`${t(`role.${role}`)} — ${t("jobTitle")}`}
                    value={draft.roleMapping[role].jobTitleId ?? ""}
                    onChange={(v) => setMapping(role, "jobTitleId", v)}
                    options={titleOptions}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      </fieldset>

      <div className="sticky bottom-0 mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-[#2f4434] bg-[#1f3024] py-3">
        {state.kind === "conflict" && (
          <p role="alert" className="mr-auto flex flex-wrap items-center gap-2 text-[13px] text-amber-200">
            {t("conflict")}
            <button type="button" onClick={onReload} className="h-9 rounded-lg border border-amber-300/50 px-3 text-[13px] font-medium hover:bg-amber-300/10">
              {t("reload")}
            </button>
          </p>
        )}
        {state.kind === "error" && (
          <p role="alert" className="mr-auto text-[13px] text-rose-300">
            {t(state.code)}
          </p>
        )}
        <button
          type="button"
          disabled={!dirty || saving}
          onClick={() => {
            setDraft(initial);
            setState({ kind: "idle" });
          }}
          className="h-10 rounded-lg border border-[#3d5a44] px-4 text-[13px] text-[#dbe9d6] hover:bg-[#2a4030] disabled:opacity-40"
        >
          {t("discard")}
        </button>
        <button
          type="button"
          disabled={!dirty || saving}
          onClick={save}
          aria-label={saving ? t("saving") : t("save")}
          className="h-10 rounded-lg bg-[#c5f27a] px-4 text-[13px] font-semibold text-[#14210f] hover:bg-[#d4f797] disabled:opacity-40"
        >
          {saving ? t("saving") : t("save")}
        </button>
      </div>
    </RadarCollapsible>
  );
}
