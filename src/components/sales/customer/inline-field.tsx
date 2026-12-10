"use client";

import { useId, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { FIELD_INPUT, SELECT_WRAP } from "@/components/sales/customer/customer-inputs";
import { Icon } from "@/components/sales/customer/customer-icons";
import { FOCUS_RING } from "@/components/sales/customer/customer-ui";
import { actionErrorMessage } from "@/lib/action-error";
import { useTranslations } from "next-intl";

// Trường sửa tại chỗ kiểu Bitrix24: nhãn trên, giá trị dưới; bút chì hiện khi hover / focus; Enter lưu,
// Esc huỷ (ô nhiều dòng: Ctrl/⌘+Enter lưu); rời ô cũng lưu. Trống → "Thêm …" mờ, bấm để nhập.

type FieldKind = "text" | "tel" | "email" | "textarea" | "number" | "date";

interface InlineFieldProps {
  label: string;
  /** Giá trị đã lưu ("" = trống). */
  value: string;
  /** Chữ gợi ý khi trống, VD "Thêm số điện thoại". */
  emptyLabel: string;
  canEdit: boolean;
  kind?: FieldKind;
  maxLength?: number;
  required?: boolean;
  hint?: string;
  placeholder?: string;
  /** Hiển thị giá trị (link tel:, chip tag…). */
  renderValue?: (value: string) => ReactNode;
  /** Lưu — ném lỗi nếu thất bại (giữ ô đang sửa). */
  onSave: (next: string) => Promise<void>;
}

const PENCIL_BTN = `inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-500 transition-[opacity,colors] hover:bg-white hover:text-blue-600 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 focus-visible:opacity-100 ${FOCUS_RING}`;
const EMPTY_BTN = `inline-flex items-center gap-1 rounded text-[13px] text-slate-500 transition-colors hover:text-blue-600 ${FOCUS_RING}`;
const SMALL_PRIMARY = "inline-flex h-7 items-center rounded-md bg-blue-600 px-2.5 text-[12px] font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50";
const SMALL_GHOST = "inline-flex h-7 items-center rounded-md px-2 text-[12px] font-medium text-slate-600 transition-colors hover:bg-slate-100";

/** Giá trị vừa lưu hiển thị ngay, tới khi server trả giá trị mới (prop đổi) thì dùng prop. */
function useShownValue(value: string) {
  const [local, setLocal] = useState<{ value: string; base: string } | null>(null);
  const shown = local && local.base === value ? local.value : value;
  return [shown, (next: string) => setLocal({ value: next, base: value })] as const;
}

export function InlineField({ label, value, emptyLabel, canEdit, kind = "text", maxLength = 200, required, hint, placeholder, renderValue, onSave }: InlineFieldProps) {
  const t = useTranslations("components.sales.customer.inlineField");
  const [shown, setShown] = useShownValue(value);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const pencilRef = useRef<HTMLButtonElement>(null);

  function start() {
    if (!canEdit) return;
    setDraft(shown);
    setError(null);
    setEditing(true);
  }

  /** Đóng ô sửa; `refocus` = trả focus về nút bút chì (Esc / Huỷ / Enter), không khi rời ô bằng chuột. */
  function close(refocus: boolean) {
    setEditing(false);
    setError(null);
    if (refocus) requestAnimationFrame(() => pencilRef.current?.focus());
  }
  const cancel = () => close(true);

  async function commit(refocus = true) {
    if (saving) return;
    const next = draft.trim();
    if (next === shown.trim()) return close(refocus);
    if (required && !next) {
      setError(t("khongDuocDeTrong", { label }));
      return;
    }
    setSaving(true);
    try {
      await onSave(next);
      setShown(next);
      close(refocus);
    } catch (err) {
      // onSave đã báo lỗi (toast) — giữ ô để sửa lại, hiện lý do ngay dưới ô (vd tên trùng khách khác — OGS-57).
      setError(actionErrorMessage(err, t("khongLuuDuoc")));
    } finally {
      setSaving(false);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cancel();
    } else if (e.key === "Enter" && (kind !== "textarea" || e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void commit();
    }
  }

  // Rời khỏi cụm sửa (không phải sang nút Lưu / Huỷ) → lưu.
  function onBlur(e: FocusEvent<HTMLDivElement>) {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    void commit(false);
  }

  return (
    <div className={`group -mx-2 rounded-lg px-2 py-1.5 transition-colors ${editing ? "bg-slate-50" : canEdit ? "hover:bg-slate-50" : ""}`}>
      <div className="flex min-h-6 items-center justify-between gap-2">
        <label htmlFor={editing ? inputId : undefined} className="text-[12px] font-medium text-slate-500">{label}</label>
        {canEdit && !editing && shown && (
          <button ref={pencilRef} type="button" onClick={start} aria-label={t("sua", { value: label.toLowerCase() })} title={t("sua", { value: label.toLowerCase() })} className={PENCIL_BTN}>
            <Icon name="pencil" size={13} />
          </button>
        )}
      </div>
      {editing ? (
        <div onBlur={onBlur} className="mt-1 space-y-1.5">
          {kind === "textarea" ? (
            <textarea
              id={inputId}
              autoFocus
              rows={3}
              value={draft}
              maxLength={maxLength}
              placeholder={placeholder}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
              aria-invalid={!!error}
              className={`${FIELD_INPUT} h-auto resize-y py-2`}
            />
          ) : (
            <input
              id={inputId}
              autoFocus
              type={kind === "tel" ? "tel" : kind === "email" ? "email" : kind === "number" ? "number" : kind === "date" ? "date" : "text"}
              inputMode={kind === "tel" ? "tel" : kind === "email" ? "email" : kind === "number" ? "decimal" : undefined}
              value={draft}
              maxLength={kind === "number" || kind === "date" ? undefined : maxLength}
              placeholder={placeholder}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
              aria-invalid={!!error}
              className={FIELD_INPUT}
            />
          )}
          {error && <p className="text-[12px] font-medium text-red-600">{error}</p>}
          <div className="flex items-center gap-1.5">
            <button type="button" className={SMALL_PRIMARY} disabled={saving} onMouseDown={(e) => e.preventDefault()} onClick={() => void commit()}>
              {saving ? t("dangLuu") : t("luu")}
            </button>
            <button type="button" className={SMALL_GHOST} onMouseDown={(e) => e.preventDefault()} onClick={cancel}>{t("huy")}</button>
            <span className="ml-auto hidden text-[11px] text-slate-500 sm:inline">{kind === "textarea" ? t("ctrlEnterLuuEscHuy") : hint ?? t("enterLuuEscHuy")}</span>
          </div>
        </div>
      ) : shown ? (
        <div className="mt-0.5 min-w-0 break-words text-[13px] leading-5 text-slate-800">{renderValue ? renderValue(shown) : shown}</div>
      ) : canEdit ? (
        <button type="button" onClick={start} className={`mt-0.5 ${EMPTY_BTN}`}>
          <Icon name="plus" size={12} strokeWidth={2} />
          {emptyLabel}
        </button>
      ) : (
        <p className="mt-0.5 text-[13px] text-slate-500">{t("chuaCo")}</p>
      )}
    </div>
  );
}

interface InlineSelectFieldProps {
  label: string;
  value: string;
  /** `leading` (avatar người…) hiện trong menu chọn. */
  options: CustomSelectOption[];
  emptyLabel: string;
  canEdit: boolean;
  renderValue?: (value: string) => ReactNode;
  onSave: (next: string) => Promise<void>;
}

/** Trường chọn (người phụ trách, trường tuỳ chỉnh dạng chọn): chọn là lưu ngay. */
export function InlineSelectField({ label, value, options, emptyLabel, canEdit, renderValue, onSave }: InlineSelectFieldProps) {
  const t = useTranslations("components.sales.customer.inlineField");
  const [shown, setShown] = useShownValue(value);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const selectId = useId();
  const current = options.find((o) => o.value === shown);

  async function pick(next: string) {
    if (next === shown) return setEditing(false);
    setSaving(true);
    try {
      await onSave(next);
      setShown(next);
      setEditing(false);
    } catch {
      // đã báo lỗi
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={`group -mx-2 rounded-lg px-2 py-1.5 transition-colors ${editing ? "bg-slate-50" : canEdit ? "hover:bg-slate-50" : ""}`}>
      <div className="flex min-h-6 items-center justify-between gap-2">
        <span id={`${selectId}-label`} className="text-[12px] font-medium text-slate-500">{label}</span>
        {canEdit && !editing && current && shown && (
          <button type="button" onClick={() => setEditing(true)} aria-label={t("sua", { value: label.toLowerCase() })} title={t("sua", { value: label.toLowerCase() })} className={PENCIL_BTN}>
            <Icon name="pencil" size={13} />
          </button>
        )}
      </div>
      {editing ? (
        <div
          className="mt-1 flex items-center gap-1.5"
          onKeyDown={(e) => {
            if (e.key === "Escape" && !e.defaultPrevented) setEditing(false);
          }}
        >
          <div className={`min-w-0 flex-1 ${SELECT_WRAP}`}>
            <CustomSelect id={selectId} value={shown} onChange={(v) => void pick(v)} options={options} disabled={saving} aria-labelledby={`${selectId}-label`} />
          </div>
          <button type="button" className={SMALL_GHOST} onClick={() => setEditing(false)}>{t("huy")}</button>
        </div>
      ) : shown && current ? (
        <div className="mt-0.5 min-w-0 text-[13px] leading-5 text-slate-800">{renderValue ? renderValue(shown) : current.label}</div>
      ) : canEdit ? (
        <button type="button" onClick={() => setEditing(true)} className={`mt-0.5 ${EMPTY_BTN}`}>
          <Icon name="plus" size={12} strokeWidth={2} />
          {emptyLabel}
        </button>
      ) : (
        <p className="mt-0.5 text-[13px] text-slate-500">{t("chuaCo")}</p>
      )}
    </div>
  );
}
