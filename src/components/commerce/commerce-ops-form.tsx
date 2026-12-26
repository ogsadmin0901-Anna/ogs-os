"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { OS_ACTION_CLASS, OS_INPUT_CLASS } from "@/components/os/os-ui";
import { BTN_GHOST, FinModal } from "@/components/finance/finance-ui";
import { useCommerceT } from "@/components/commerce/commerce-locale";
import { createCommerceOps, getCommerceOpsFormOptions, updateCommerceOps } from "@/actions/commerce-ops";
import { actionErrorMessage } from "@/lib/action-error";
import { TAB_TYPE, TRI_STATES, type CommerceTab } from "@/lib/commerce/commerce-catalog";
import type { CommerceMsgKey } from "@/lib/commerce/commerce-i18n";
import { OPS_FIELDS, type OpsFieldSpec } from "@/lib/commerce/commerce-ops-fields";
import { emptyDetails, numberToInput, parseDecimalInput, parseMoneyInput, type FieldErrors } from "@/lib/commerce/commerce-ops-model";
import type { OpsFormOptions, OpsRecordRow } from "@/lib/commerce/commerce-ops-types";
import { isProjectMismatch, projectAfterCustomerChange, projectOptionsForCustomer } from "@/lib/commerce/customer-project-model";
import { cn } from "@/lib/utils";

// Form tạo / sửa hồ sơ vận hành Commerce (OGS-80 mục 6.1, 7): phần chung (tên, khách, dự án, PIC) + ô riêng của tab. Khách / dự án chỉ
// hiện cái người dùng xem được. OGS-292: ô Dự án chỉ liệt kê dự án đã gắn với khách đang chọn (chưa chọn khách → trống); đổi khách thì
// xoá dự án không thuộc khách mới; hồ sơ cũ đang lệch giữ nguyên giá trị + dòng cảnh báo. Server kiểm lại tất cả và trả lỗi THEO Ô.
// Mobile: 1 cột.

interface SaleRow {
  name: string;
  date: string;
}
interface LinkRow {
  label: string;
  url: string;
}

function initialTexts(row: OpsRecordRow | null, tab: CommerceTab): Record<string, string> {
  const details: Record<string, unknown> = { ...emptyDetails(TAB_TYPE[tab]), ...(row?.details ?? {}) };
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(details)) {
    if (Array.isArray(v)) continue;
    out[k] = typeof v === "number" ? numberToInput(v) : v == null ? "" : String(v);
  }
  return out;
}

function FieldShell({ label, error, required, htmlFor, wide, children }: { label: string; error?: string; required?: boolean; htmlFor?: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={cn("min-w-0", wide && "sm:col-span-2")}>
      <label htmlFor={htmlFor} className="mb-1 block text-[11px] font-medium text-slate-500">
        {label}
        {required && <span className="text-red-600"> *</span>}
      </label>
      {children}
      {error && (
        <p role="alert" className="mt-1 text-[11px] font-medium text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

const inputClass = (error?: string) => cn(OS_INPUT_CLASS, error && "border-red-400 bg-red-50/40 focus:border-red-500 focus:ring-red-200");

function SpecInput({ spec, value, onChange, error }: { spec: OpsFieldSpec; value: string; onChange: (v: string) => void; error?: string }) {
  const { t } = useCommerceT();
  const id = useId();
  const placeholder = spec.placeholder ? t(spec.placeholder) : undefined;
  let control: ReactNode;
  if (spec.kind === "textarea") {
    control = <textarea id={id} rows={3} value={value} onChange={(e) => onChange(e.target.value)} className={cn(inputClass(error), "h-auto min-h-16 py-1.5")} />;
  } else if (spec.kind === "tri") {
    control = (
      <CustomSelect
        id={id}
        size="sm"
        value={value}
        onChange={onChange}
        options={TRI_STATES.map((s) => ({ value: s, label: t(`tri.${s}` as CommerceMsgKey) }))}
      />
    );
  } else {
    const numeric = spec.kind === "money" || spec.kind === "decimal";
    control = (
      <input
        id={id}
        type={spec.kind === "url" ? "url" : "text"}
        inputMode={spec.kind === "money" ? "numeric" : spec.kind === "decimal" ? "decimal" : undefined}
        maxLength={spec.kind === "currency" ? 3 : undefined}
        value={value}
        placeholder={placeholder}
        aria-invalid={!!error || undefined}
        onChange={(e) => onChange(spec.kind === "currency" ? e.target.value.toUpperCase() : e.target.value)}
        className={cn(inputClass(error), numeric && "text-right tabular-nums")}
      />
    );
  }
  return (
    <FieldShell label={t(spec.label)} error={error} required={spec.required} htmlFor={id} wide={spec.wide}>
      {control}
    </FieldShell>
  );
}

function SelectInput({
  label,
  value,
  onChange,
  options,
  error,
  hint,
  warning,
  emptyText,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: CustomSelectOption[];
  error?: string;
  hint?: string;
  /** Cảnh báo (không chặn) dưới ô — vd hồ sơ cũ có dự án không thuộc khách (OGS-292). Có lỗi thì chỉ hiện lỗi. */
  warning?: string;
  emptyText?: string;
}) {
  const { t } = useCommerceT();
  const id = useId();
  return (
    <FieldShell label={label} error={error} required htmlFor={id}>
      <CustomSelect id={id} size="sm" value={value} onChange={onChange} options={options} placeholder={t("form.choose")} emptyText={emptyText ?? t("form.noOptions")} />
      {warning && !error && (
        <p role="status" data-commerce-project-mismatch className="mt-1 text-[11px] font-medium text-amber-700">
          {warning}
        </p>
      )}
      {hint && !error && !warning && <p className="mt-1 text-[10px] text-slate-400">{hint}</p>}
    </FieldShell>
  );
}

/** Danh sách 2 cột (lịch sale / link bằng chứng): thêm / xoá dòng, lỗi theo từng ô của dòng. */
function RowsEditor<R extends object>({
  title,
  rows,
  onChange,
  blank,
  columns,
  errors,
  prefix,
}: {
  title: string;
  rows: R[];
  onChange: (rows: R[]) => void;
  blank: R;
  columns: readonly { key: keyof R & string; label: string; type?: "date" | "url" | "text"; placeholder?: string }[];
  errors: FieldErrors;
  prefix: string;
}) {
  const { t } = useCommerceT();
  const listError = errors[prefix];
  return (
    <fieldset className="min-w-0 sm:col-span-2">
      <legend className="mb-1 text-[11px] font-medium text-slate-500">{title}</legend>
      <ul className="space-y-2">
        {rows.map((row, i) => (
          <li key={i} className="grid grid-cols-1 gap-2 rounded-md border border-os-line p-2 sm:grid-cols-[1fr_1fr_auto] sm:items-start">
            {columns.map((c) => {
              const err = errors[`${prefix}.${i}.${c.key}`];
              return (
                <div key={c.key} className="min-w-0">
                  <input
                    aria-label={`${c.label} ${i + 1}`}
                    type={c.type ?? "text"}
                    value={String(row[c.key] ?? "")}
                    placeholder={c.placeholder ?? c.label}
                    aria-invalid={!!err || undefined}
                    onChange={(e) => onChange(rows.map((r, j) => (j === i ? { ...r, [c.key]: e.target.value } : r)))}
                    className={inputClass(err)}
                  />
                  {err && <p role="alert" className="mt-1 text-[11px] font-medium text-red-600">{t(err)}</p>}
                </div>
              );
            })}
            <button type="button" onClick={() => onChange(rows.filter((_, j) => j !== i))} className={cn(BTN_GHOST, "h-8")} aria-label={`${t("form.removeRow")} ${i + 1}`}>
              <Trash2 size={13} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => onChange([...rows, { ...blank }])} className={cn(BTN_GHOST, "mt-2")}>
        <Plus size={12} aria-hidden /> {t("form.addRow")}
      </button>
      {listError && <p role="alert" className="mt-1 text-[11px] font-medium text-red-600">{t(listError)}</p>}
    </fieldset>
  );
}

export function CommerceOpsFormDialog({ tab, initial, onClose, onSaved }: { tab: CommerceTab; initial: OpsRecordRow | null; onClose: () => void; onSaved?: (id: string) => void }) {
  const { t } = useCommerceT();
  const router = useRouter();
  const type = TAB_TYPE[tab];
  const [options, setOptions] = useState<OpsFormOptions | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [name, setName] = useState(initial?.name ?? "");
  const [customerId, setCustomerId] = useState(initial?.customer?.id ?? "");
  const [projectId, setProjectId] = useState(initial?.project?.id ?? "");
  const [picUserId, setPicUserId] = useState(initial?.pic?.id ?? "");
  const [texts, setTexts] = useState(() => initialTexts(initial, tab));
  const [sales, setSales] = useState<SaleRow[]>(() => (initial?.type === "ECOMMERCE" ? initial.details.saleCalendar.map((s) => ({ ...s })) : []));
  const [links, setLinks] = useState<LinkRow[]>(() => (initial?.type === "CROSS_BORDER" ? initial.details.evidenceLinks.map((l) => ({ ...l })) : []));

  useEffect(() => {
    let alive = true;
    getCommerceOpsFormOptions()
      .then((o) => alive && setOptions(o))
      .catch((err: unknown) => alive && setLoadError(actionErrorMessage(err, t("form.loadOptionsError"))));
    return () => {
      alive = false;
    };
  }, [t]);

  // Giá trị đang lưu có thể không còn trong danh sách (khách / dự án không xem được nữa) → vẫn hiện để người dùng thấy và đổi.
  const withCurrent = (opts: readonly { value: string; label: string }[], current: { id: string; label: string } | null) =>
    current && !opts.some((o) => o.value === current.id) ? [{ value: current.id, label: current.label }, ...opts] : [...opts];
  const customerOptions = withCurrent(options?.customers ?? [], initial?.customer ? { id: initial.customer.id, label: initial.customer.code ? `${initial.customer.code} · ${initial.customer.name}` : initial.customer.name } : null);
  // OGS-292: chỉ dự án đã gắn với khách đang chọn. Hồ sơ cũ đang lệch: dự án đang lưu vẫn hiện (kèm cảnh báo) tới khi người sửa đổi.
  const customerProjects = options?.customerProjects ?? {};
  const savedProject = initial?.project && projectId === initial.project.id ? { id: initial.project.id, label: initial.project.code ? `${initial.project.code} · ${initial.project.name}` : initial.project.name } : null;
  const projectOptions = withCurrent(projectOptionsForCustomer(options?.projects ?? [], customerProjects, customerId), savedProject);
  const projectMismatch = !!options && isProjectMismatch(customerProjects, customerId, projectId);
  const changeCustomer = (next: string) => {
    setCustomerId(next);
    setProjectId((cur) => projectAfterCustomerChange(customerProjects, next, cur));
  };
  const userOptions = withCurrent(options?.users ?? [], initial?.pic ? { id: initial.pic.id, label: initial.pic.name } : null);

  const err = (key: string) => (errors[key] ? t(errors[key]) : undefined);
  const setText = (key: string) => (v: string) => setTexts((prev) => ({ ...prev, [key]: v }));

  function buildDetails(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const spec of OPS_FIELDS[type]) {
      const raw = texts[spec.key] ?? "";
      out[spec.key] = spec.kind === "money" ? parseMoneyInput(raw) : spec.kind === "decimal" ? parseDecimalInput(raw) : raw;
    }
    if (type === "ECOMMERCE") out.saleCalendar = sales;
    if (type === "CROSS_BORDER") out.evidenceLinks = links;
    return out;
  }

  async function save() {
    setBusy(true);
    try {
      const payload = { name, customerId, projectId, picUserId, details: buildDetails() };
      const result = initial ? await updateCommerceOps(initial.id, payload) : await createCommerceOps(tab, payload);
      if (!result.ok) {
        setErrors(result.fieldErrors);
        toast.error(t("form.fixErrors"));
        return;
      }
      setErrors({});
      toast.success(initial ? t("form.saved") : t("form.created"));
      router.refresh();
      onSaved?.(result.id);
      onClose();
    } catch (e) {
      toast.error(actionErrorMessage(e, t("form.saveError")));
    } finally {
      setBusy(false);
    }
  }

  const title = t(initial ? "form.editTitle" : "form.createTitle", { tab: t(`tab.${tab}` as CommerceMsgKey) });
  return (
    <FinModal
      open
      title={title}
      onClose={onClose}
      busy={busy}
      width={760}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className={BTN_GHOST}>
            {t("form.cancel")}
          </button>
          <button type="button" data-commerce-save onClick={() => void save()} disabled={busy || !options} className={OS_ACTION_CLASS}>
            {busy ? t("form.saving") : t("form.save")}
          </button>
        </>
      }
    >
      {loadError ? (
        <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-800">
          {loadError}
        </p>
      ) : !options ? (
        <p className="text-[12px] text-slate-500">{t("form.loading")}</p>
      ) : (
        <div className="space-y-4">
          <section aria-label={t("detail.info")} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {/* i18n-ignore — "field.name" là khoá chữ Commerce (SpecInput tự dịch) */}
            <SpecInput spec={{ key: "name", label: "field.name", kind: "text", required: true, wide: true }} value={name} onChange={setName} error={err("name")} />
            <SelectInput label={t("field.customerId")} value={customerId} onChange={changeCustomer} options={customerOptions} error={err("customerId")} hint={t("form.customerHint")} />
            <SelectInput
              label={t("field.projectId")}
              value={projectId}
              onChange={setProjectId}
              options={projectOptions}
              error={err("projectId")}
              hint={t("form.projectHint")}
              warning={projectMismatch ? t("flag.projectMismatch") : undefined}
              emptyText={customerId ? t("form.projectNoneForCustomer") : t("form.projectPickCustomer")}
            />
            <SelectInput label={t("field.picUserId")} value={picUserId} onChange={setPicUserId} options={userOptions} error={err("picUserId")} />
          </section>
          <section aria-label={t("detail.channel")} className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2">
            {OPS_FIELDS[type].map((spec) => (
              <SpecInput key={spec.key} spec={spec} value={texts[spec.key] ?? ""} onChange={setText(spec.key)} error={err(spec.key)} />
            ))}
            {type === "ECOMMERCE" && (
              <RowsEditor<SaleRow>
                title={t("field.saleCalendar")}
                rows={sales}
                onChange={setSales}
                blank={{ name: "", date: "" }}
                columns={[
                  { key: "name", label: t("field.saleName") },
                  { key: "date", label: t("field.saleDate"), type: "date" },
                ]}
                errors={errors}
                prefix="saleCalendar"
              />
            )}
            {type === "CROSS_BORDER" && (
              <RowsEditor<LinkRow>
                title={t("field.evidenceLinks")}
                rows={links}
                onChange={setLinks}
                blank={{ label: "", url: "" }}
                columns={[
                  { key: "label", label: t("field.evidenceLabel") },
                  { key: "url", label: t("field.evidenceUrl"), type: "url", placeholder: t("ph.url") },
                ]}
                errors={errors}
                prefix="evidenceLinks"
              />
            )}
          </section>
        </div>
      )}
    </FinModal>
  );
}
