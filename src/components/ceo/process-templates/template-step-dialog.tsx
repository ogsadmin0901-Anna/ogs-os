"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { CustomSelect } from "@/components/custom-select";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { OPS_GROUPS, STEP_CYCLES, STEP_PLATFORMS } from "@/lib/ecom-ops/ecom-ops-model";
import {
  DESCRIPTION_MAX,
  DUE_CODES,
  DUE_CODES_WITH_OFFSET,
  DUE_OFFSET_MAX,
  PARENT_GROUP_NAMES,
  TITLE_MAX,
  type DraftFields,
} from "@/lib/process-templates/template-edit-model";

// OGS-429 — form sửa 1 dòng của màn sửa mẫu (việc cha / mục con): tên, phần (việc cha), chu kỳ (chỉ việc cha thêm mới), mã hạn + số ngày,
// giờ hạn, sàn, nhóm, mô tả. Hộp thoại portal ra document.body; trên iPhone các ô xếp dọc, nút cao 40px.

export interface StepFormValue extends DraftFields {
  cycle?: string;
  groupName?: string;
}

/** Mã hạn → khoá chữ (editor.han.<khoá>). */
export const DUE_LABEL_KEY: Readonly<Record<string, string>> = { D: "ngay", FRI: "thuSau", M5: "ngayNam", M25: "ngayHaiNam", "D-n": "truoc", "D+n": "sau" };

const FIELD = "block text-[12px] font-medium text-slate-600";
const CONTROL = "mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-[14px] text-os-ink focus:outline-none focus:ring-1 focus:ring-blue-400";

export function TemplateStepDialog(props: {
  open: boolean;
  kind: "parent" | "child";
  /** Việc cha thêm mới → chọn được chu kỳ; việc cha đã có → khoá. */
  cycleEditable: boolean;
  isNew: boolean;
  initial: StepFormValue;
  onDone: (value: StepFormValue) => void;
  onCancel: () => void;
}) {
  if (!props.open || typeof document === "undefined") return null;
  return createPortal(<DialogBody {...props} />, document.body);
}

function DialogBody({ kind, cycleEditable, isNew, initial, onDone, onCancel }: Parameters<typeof TemplateStepDialog>[0]) {
  const t = useTranslations("app.dashboard.ceo.processTemplates.editor");
  const tp = useTranslations("app.dashboard.ceo.processTemplates.page");
  const [v, setV] = useState<StepFormValue>(initial);
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();
  const ids = { title: useId(), offset: useId(), time: useId(), desc: useId() };
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true, initialFocusRef: inputRef });
  const set = (patch: Partial<StepFormValue>) => setV((cur) => ({ ...cur, ...patch }));
  const withOffset = DUE_CODES_WITH_OFFSET.includes(v.dueCode);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      onCancel();
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [onCancel]);

  const submit = () => {
    const title = v.title.trim();
    if (!title) return setError(t("loiTen"));
    if (withOffset && (!Number.isInteger(v.dueOffset) || v.dueOffset < 0 || v.dueOffset > DUE_OFFSET_MAX)) return setError(t("loiSoNgay"));
    if (!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v.dueTime)) return setError(t("loiGio"));
    onDone({ ...v, title, dueOffset: withOffset ? v.dueOffset : 0, description: v.description?.trim() ? v.description : null });
  };

  const heading = kind === "parent" ? (isNew ? t("themViecCha") : t("suaViecCha")) : isNew ? t("themMucCon") : t("suaMucCon");
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={onCancel} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative flex max-h-[92dvh] w-full max-w-[560px] flex-col rounded-t-xl border border-slate-200 bg-white shadow-2xl sm:w-[min(94vw,560px)] sm:rounded-xl"
        data-template-step-dialog
      >
        <h3 id={titleId} className="border-b border-slate-100 px-5 py-3 text-[15px] font-semibold text-slate-900">
          {heading}
        </h3>
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto px-5 py-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor={ids.title} className={FIELD}>
              {t("ten")} <span className="text-red-500">*</span>
            </label>
            <input
              id={ids.title}
              ref={inputRef}
              value={v.title}
              maxLength={TITLE_MAX}
              onChange={(e) => set({ title: e.target.value })}
              className={CONTROL}
            />
          </div>
          {kind === "parent" && (
            <div>
              <span className={FIELD}>{t("phan")}</span>
              <div className="mt-1">
                <CustomSelect
                  value={v.groupName ?? ""}
                  onChange={(groupName) => set({ groupName })}
                  options={PARENT_GROUP_NAMES.map((g) => ({ value: g, label: g }))}
                  aria-label={t("phan")}
                />
              </div>
            </div>
          )}
          {kind === "parent" && (
            <div>
              <span className={FIELD}>{tp("cotChuKy")}</span>
              {cycleEditable ? (
                <div className="mt-1">
                  <CustomSelect
                    value={v.cycle ?? ""}
                    onChange={(cycle) => set({ cycle })}
                    options={STEP_CYCLES.map((c) => ({ value: c, label: tp(`cycle.${c}`) }))}
                    aria-label={tp("cotChuKy")}
                  />
                </div>
              ) : (
                <p className="mt-1 flex min-h-10 items-center rounded-lg bg-slate-50 px-3 text-[13px] text-slate-600">
                  {v.cycle && (STEP_CYCLES as readonly string[]).includes(v.cycle) ? tp(`cycle.${v.cycle}`) : "—"} · {t("khoaChuKy")}
                </p>
              )}
            </div>
          )}
          <div>
            <span className={FIELD}>{tp("cotHan")}</span>
            <div className="mt-1">
              <CustomSelect
                value={v.dueCode}
                onChange={(dueCode) => set({ dueCode })}
                options={DUE_CODES.map((c) => ({ value: c, label: t(`han.${DUE_LABEL_KEY[c]}`) }))}
                aria-label={tp("cotHan")}
              />
            </div>
          </div>
          {withOffset && (
            <div>
              <label htmlFor={ids.offset} className={FIELD}>
                {t("soNgay")}
              </label>
              <input
                id={ids.offset}
                type="number"
                inputMode="numeric"
                min={0}
                max={DUE_OFFSET_MAX}
                value={Number.isFinite(v.dueOffset) ? v.dueOffset : ""}
                onChange={(e) => set({ dueOffset: e.target.value === "" ? Number.NaN : Math.trunc(Number(e.target.value)) })}
                className={CONTROL}
              />
            </div>
          )}
          <div>
            <label htmlFor={ids.time} className={FIELD}>
              {tp("cotGio")}
            </label>
            <input id={ids.time} type="time" value={v.dueTime} onChange={(e) => set({ dueTime: e.target.value })} className={CONTROL} />
          </div>
          <div>
            <span className={FIELD}>{tp("cotSan")}</span>
            <div className="mt-1">
              <CustomSelect
                value={v.platform}
                onChange={(platform) => set({ platform })}
                options={STEP_PLATFORMS.map((p) => ({ value: p, label: tp(`san.${p}`) }))}
                aria-label={tp("cotSan")}
              />
            </div>
          </div>
          <div>
            <span className={FIELD}>{tp("cotNhom")}</span>
            <div className="mt-1">
              <CustomSelect
                value={v.opsGroup}
                onChange={(opsGroup) => set({ opsGroup })}
                options={OPS_GROUPS.map((g) => ({ value: g, label: g }))}
                aria-label={tp("cotNhom")}
              />
            </div>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor={ids.desc} className={FIELD}>
              {t("moTa")}
            </label>
            <textarea
              id={ids.desc}
              value={v.description ?? ""}
              maxLength={DESCRIPTION_MAX}
              rows={kind === "parent" ? 5 : 3}
              onChange={(e) => set({ description: e.target.value })}
              className="mt-1 w-full resize-y rounded-lg border border-slate-200 px-3 py-2 text-[14px] focus:outline-none focus:ring-1 focus:ring-blue-400"
            />
            <p className="mt-1 text-[11px] text-slate-500">{kind === "parent" ? t("goiYMoTaCha") : t("goiYMucCon")}</p>
          </div>
          {error && (
            <p role="alert" className="text-[12px] text-red-600 sm:col-span-2">
              {error}
            </p>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3">
          <Button variant="ghost" className="h-10 px-4" onClick={onCancel}>
            {t("huy")}
          </Button>
          <Button className="h-10 px-4" onClick={submit}>
            {t("xong")}
          </Button>
        </div>
      </div>
    </div>
  );
}
