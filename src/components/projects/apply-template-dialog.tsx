"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, ClipboardList } from "lucide-react";
import { GoalModal } from "@/components/goals/goal-modal";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { actionErrorMessage } from "@/lib/action-error";
import { vnToday } from "@/lib/calendar-time";
import { cn } from "@/lib/utils";
import {
  applyTemplate,
  listProcessTemplates,
  listTemplateCustomers,
  listTemplateProjects,
  previewTemplateApplication,
} from "@/actions/process-templates";
import { ALL_CATEGORIES, appliedNotice, canSubmitApply, customerOptionLabel, customerProjectsHref, defaultEpicId, filterTemplatesByCategory, formatYmd, groupSteps, pendingStepIds, stepDueDate } from "@/lib/process-templates/apply-model";
import type {
  ApplyTemplateResult,
  TemplateCatalog,
  TemplateCustomerOption,
  TemplatePreview,
  TemplatePreviewStep,
  TemplateProjectOption,
} from "@/lib/process-templates/types";
import { FIELD_LABEL, SelectField } from "./project-fields";
import { FOCUS, INPUT, projectHref, SECONDARY_BUTTON, SUBMIT_BUTTON } from "./project-ui";
import { useTranslations } from "next-intl";

// Hộp "Áp mẫu quy trình" (OGS-67) ở trang danh sách Dự án: B1 chọn mẫu (lọc Service Category) → B2 chọn khách rồi dự án → B3 xem trước
// (Epic, Ngày bắt đầu, bỏ tích việc) → "Tạo n việc". Hủy ở bước nào cũng chỉ đóng hộp, không ghi gì. Lỗi server hiện ngay trong hộp và giữ
// nguyên lựa chọn. Luật (hạn, PIC, nút, dòng báo trùng): src/lib/process-templates/apply-model.ts.

const NO_CUSTOMER = "__none__";
const STEP_TITLES = ["stepPickTemplate", "stepCustomerProject", "stepPreview"] as const;
type Step = 1 | 2 | 3;

const ALERT = "rounded-lg border px-3 py-2 text-[13px]";
const ALERT_ERROR = cn(ALERT, "border-rose-200 bg-rose-50 text-rose-800");
const ALERT_WARN = cn(ALERT, "border-amber-200 bg-amber-50 text-amber-900");
const MUTED = "text-[13px] text-slate-500";

function Stepper({ step }: { step: Step }) {
  const tr = useTranslations("components.projects.applyTemplateDialog");
  return (
    <ol className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]" aria-label={tr("cacBuoc")}>
      {STEP_TITLES.map((titleKey, i) => {
        const n = (i + 1) as Step;
        const active = n === step;
        const done = n < step;
        return (
          <li key={titleKey} className="flex items-center gap-1.5" aria-current={active ? "step" : undefined}>
            <span
              className={cn(
                "inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums",
                active ? "bg-blue-600 text-white" : done ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-slate-500",
              )}
            >
              {n}
            </span>
            <span className={cn(active ? "font-semibold text-slate-900" : "text-slate-600")}>{tr(titleKey)}</span>
          </li>
        );
      })}
    </ol>
  );
}

function TemplateStep({
  catalog,
  categoryId,
  onCategory,
  versionId,
  onPick,
}: {
  catalog: TemplateCatalog;
  categoryId: string;
  onCategory: (v: string) => void;
  versionId: string;
  onPick: (v: string) => void;
}) {
  const tr = useTranslations("components.projects.applyTemplateDialog");
  const shown = filterTemplatesByCategory(catalog.templates, categoryId);
  const categoryOptions: CustomSelectOption[] = [
    { value: ALL_CATEGORIES, label: tr("tatCa") },
    ...catalog.serviceCategories.map((c) => ({ value: c.id, label: c.name })),
  ];
  return (
    <div className="space-y-4">
      <SelectField label={tr("loaiDichVuServiceCategory")}>
        {(id) => <CustomSelect aria-labelledby={id} value={categoryId} onChange={onCategory} options={categoryOptions} emptyText={tr("khongCoGiaTriKhop")} />}
      </SelectField>
      <fieldset className="space-y-2">
        <legend className={FIELD_LABEL}>{tr("mauQuyTrinh")}</legend>
        {shown.length === 0 ? (
          <p data-apply-template-empty className={cn(MUTED, "rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center")}>
            {tr("chuaCoMauChoLoai")}
          </p>
        ) : (
          <ul className="space-y-2">
            {shown.map((t) => {
              const checked = t.versionId === versionId;
              return (
                <li key={t.versionId}>
                  <label
                    className={cn(
                      "flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors",
                      checked ? "border-blue-400 bg-blue-50/60" : "border-slate-200 hover:border-blue-300",
                    )}
                  >
                    <input
                      type="radio"
                      name="process-template"
                      value={t.versionId}
                      checked={checked}
                      onChange={() => onPick(t.versionId)}
                      className="mt-0.5 h-4 w-4 accent-blue-600"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold text-slate-900">
                        {t.name} <span className="font-normal text-slate-500">v{t.version}</span>
                      </span>
                      <span className="mt-0.5 block text-[12px] text-slate-600">
                        {tr("viec", { stepCount: t.stepCount, value: t.serviceCategoryName ?? tr("chuaGanLoaiDichVu") })}
                      </span>
                      {t.description && <span className="mt-0.5 block text-[12px] text-slate-500">{t.description}</span>}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </fieldset>
    </div>
  );
}

function projectOptions(projects: readonly TemplateProjectOption[], currentSpaceId: string): CustomSelectOption[] {
  // Dự án của space đang xem đứng đầu, rồi theo tên space (nhóm liền nhau cho CustomSelect).
  const sorted = [...projects].sort((a, b) => {
    const ca = a.spaceId === currentSpaceId ? 0 : 1;
    const cb = b.spaceId === currentSpaceId ? 0 : 1;
    return ca - cb || a.spaceName.localeCompare(b.spaceName, "vi") || a.name.localeCompare(b.name, "vi");
  });
  return sorted.map((p) => ({ value: p.id, label: p.code ? `${p.code} · ${p.name}` : p.name, group: p.spaceName }));
}

function TargetStep({
  customers,
  customerId,
  onCustomer,
  projects,
  projectId,
  onProject,
  currentSpaceId,
}: {
  customers: readonly TemplateCustomerOption[];
  customerId: string;
  onCustomer: (v: string) => void;
  projects: readonly TemplateProjectOption[] | null;
  projectId: string;
  onProject: (v: string) => void;
  currentSpaceId: string;
}) {
  const tr = useTranslations("components.projects.applyTemplateDialog");
  const customerOptions: CustomSelectOption[] = [
    { value: NO_CUSTOMER, label: tr("khongChonKhach") },
    ...customers.map((c) => ({ value: c.id, label: customerOptionLabel(c) })),
  ];
  const customer = customers.find((c) => c.id === customerId) ?? null;
  return (
    <div className="space-y-4">
      <SelectField label={tr("khachHang")} hint={tr("danhSachDuAnLoc")}>
        {(id) => (
          <CustomSelect
            aria-labelledby={id}
            value={customerId}
            onChange={onCustomer}
            options={customerOptions}
            alwaysSearchable
            emptyText={tr("khongTimThayKhach")}
          />
        )}
      </SelectField>
      <SelectField label={tr("duAn")}>
        {(id) =>
          projects === null ? (
            <p className={MUTED}>{tr("dangTaiDuAn")}</p>
          ) : projects.length === 0 ? (
            <div data-apply-template-no-project className={cn(MUTED, "rounded-lg border border-dashed border-slate-200 px-3 py-3 text-center")}>
              <p>{customer ? tr("khachChuaCoDuAnXem") : tr("chuaCoDuAnXem")}</p>
              {/* Khách chưa có dự án (OGS-114): sang hồ sơ khách, tab Dự án & Việc để gắn / tạo dự án rồi quay lại áp mẫu. */}
              {customer && (
                <Link
                  data-apply-template-create-project
                  href={customerProjectsHref(customer)}
                  className={cn("mt-1 inline-block rounded font-medium text-blue-700 underline hover:text-blue-800", FOCUS)}
                >
                  {tr("taoDuAnChoKhachNay")}
                </Link>
              )}
            </div>
          ) : (
            <CustomSelect
              aria-labelledby={id}
              value={projectId}
              onChange={onProject}
              options={projectOptions(projects, currentSpaceId)}
              placeholder={tr("chonDuAn")}
              emptyText={tr("khongTimThayDuAn")}
            />
          )
        }
      </SelectField>
    </div>
  );
}

function StepRow({
  step,
  startDate,
  checked,
  onToggle,
  disabled,
}: {
  step: TemplatePreviewStep;
  startDate: string;
  checked: boolean;
  onToggle: () => void;
  disabled: boolean;
}) {
  const tlLibText = useTranslations("common.libText");
  const tr = useTranslations("components.projects.applyTemplateDialog");
  const exists = step.existing !== null;
  const due = startDate ? formatYmd(stepDueDate(startDate, step.offsetDays)) : "—";
  return (
    <li data-apply-template-step={step.stepKey} className={cn("flex items-start gap-3 px-3 py-2", exists && "bg-slate-50")}>
      <input
        type="checkbox"
        aria-label={step.title}
        checked={exists || checked}
        disabled={exists || disabled}
        onChange={onToggle}
        className="mt-0.5 h-4 w-4 accent-blue-600 disabled:cursor-not-allowed"
      />
      <div className="min-w-0 flex-1">
        <p className={cn("text-[13px] font-medium", exists ? "text-slate-500" : "text-slate-900")}>{step.title}</p>
        <p className="mt-0.5 text-[12px] text-slate-600">
          <span className="tabular-nums">
            {tr("han", { due })} <span className="text-slate-500">{tr("ngay", { offsetDays: step.offsetDays })}</span>
          </span>
          <span aria-hidden> · </span>
          <span>PIC: {step.assignee?.name ?? <span className="text-slate-500">{tlLibText("PIC_EMPTY_LABEL")}</span>}</span>
        </p>
      </div>
      {step.existing && (
        <span data-apply-template-existing className="shrink-0 rounded-md bg-emerald-50 px-2 py-0.5 text-[12px] font-medium text-emerald-700">
          {tr("daCo", { code: step.existing.code })}
        </span>
      )}
    </li>
  );
}

function PreviewStep({
  preview,
  customerLabel,
  epicId,
  onEpic,
  startDate,
  onStartDate,
  selected,
  onToggle,
  disabled,
}: {
  preview: TemplatePreview;
  /** Khách sẽ gắn vào việc (áp từ hồ sơ Commerce — OGS-80); không truyền → không hiện dòng Khách. */
  customerLabel?: string | null;
  epicId: string;
  onEpic: (v: string) => void;
  startDate: string;
  onStartDate: (v: string) => void;
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
  disabled: boolean;
}) {
  const tr = useTranslations("components.projects.applyTemplateDialog");
  const startId = useId();
  const notice = appliedNotice(preview.template.name, preview.template.version, preview.existingCount, preview.steps.length) === null
    ? null
    : tr("daApMau", { name: preview.template.name, version: preview.template.version, existing: preview.existingCount, total: preview.steps.length });
  const groups = groupSteps(preview.steps);
  return (
    <div className="space-y-4">
      <div className="text-[13px] text-slate-700">
        <p>
          {tr("mau")} <span className="font-semibold text-slate-900">{preview.template.name}</span> {tr("phienBan")}
          <span className="font-semibold text-slate-900">v{preview.template.version}</span>
        </p>
        <p className="mt-0.5">
          {tr("duAn2")} <span className="font-semibold text-slate-900">{preview.project.code ? `${preview.project.code} · ` : ""}{preview.project.name}</span>
          <span className="text-slate-500"> ({preview.project.spaceName})</span>
        </p>
        {customerLabel && (
          <p className="mt-0.5">
            {tr("khach2")} <span className="font-semibold text-slate-900">{customerLabel}</span>
          </p>
        )}
      </div>
      {notice && (
        <p data-apply-template-notice className={ALERT_WARN}>
          {notice}
        </p>
      )}
      {preview.blocker && (
        <p role="alert" className={ALERT_ERROR}>
          {preview.blocker}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label={tr("nhomViecEpic")}>
          {(id) =>
            preview.epics.length === 0 ? (
              <p data-apply-template-no-epic role="alert" className={ALERT_ERROR}>
                {tr("duAnChuaCoEpic")}
              </p>
            ) : (
              <CustomSelect
                aria-labelledby={id}
                value={epicId}
                onChange={onEpic}
                options={preview.epics.map((e) => ({ value: e.id, label: e.label }))}
                disabled={disabled}
              />
            )
          }
        </SelectField>
        <div className="min-w-0 space-y-1.5">
          <label htmlFor={startId} className={FIELD_LABEL}>
            {tr("ngayBatDau")}
          </label>
          <input
            id={startId}
            type="date"
            required
            value={startDate}
            disabled={disabled}
            onChange={(e) => onStartDate(e.target.value)}
            className={cn(INPUT, "tabular-nums")}
          />
        </div>
      </div>
      <div className="space-y-3">
        {groups.map((g) => (
          <section key={g.name} aria-label={g.name}>
            <h3 className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-slate-500">{g.name}</h3>
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {g.steps.map((s) => (
                <StepRow key={s.id} step={s} startDate={startDate} checked={selected.has(s.id)} onToggle={() => onToggle(s.id)} disabled={disabled} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

/**
 * Mở hộp đã chọn sẵn mẫu + khách + dự án (nút "Áp checklist" ở hồ sơ Commerce — OGS-80): vào thẳng bước Xem trước, không quay lại
 * bước chọn được. Dự án chưa có Epic → nút tạo khoá như luật OGS-67.
 */
export interface ApplyTemplatePreset {
  /** Tên mẫu trong thư viện (áp phiên bản mới nhất). */
  templateName: string;
  customer: { id: string; label: string } | null;
  projectId: string;
  /** Hồ sơ Commerce gốc — server cho áp khi khách chưa gắn dự án nếu hồ sơ khớp đúng khách + dự án. */
  commerceRecordId?: string;
}

export function ApplyTemplateDialog({
  currentSpaceId,
  onClose,
  preset,
}: {
  currentSpaceId: string;
  onClose: () => void;
  preset?: ApplyTemplatePreset;
}) {
  const tr = useTranslations("components.projects.applyTemplateDialog");
  const router = useRouter();
  // Mở sẵn từ hồ sơ: vào thẳng bước Xem trước ("Đang tải…" tới khi có xem trước), không hiện bước chọn mẫu.
  const [step, setStep] = useState<Step>(preset ? 3 : 1);
  const [catalog, setCatalog] = useState<TemplateCatalog | null>(null);
  const [customers, setCustomers] = useState<TemplateCustomerOption[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState(ALL_CATEGORIES);
  const [versionId, setVersionId] = useState("");
  const [customerId, setCustomerId] = useState(preset?.customer?.id ?? NO_CUSTOMER);
  const [projects, setProjects] = useState<TemplateProjectOption[] | null>(null);
  const [projectId, setProjectId] = useState(preset?.projectId ?? "");
  const [preview, setPreview] = useState<TemplatePreview | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [epicId, setEpicId] = useState("");
  const [startDate, setStartDate] = useState(() => vnToday());
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ApplyTemplateResult | null>(null);
  /** Số lần đổi khách — để bỏ danh sách dự án về muộn của lần chọn cũ. */
  const projectsRequest = useRef(0);

  /** Tải xem trước; `keep` = tải lại sau lỗi (giữ Epic / việc đã tích nếu còn hợp lệ). */
  const loadPreview = async (keep: boolean, ids: { versionId: string; projectId: string } = { versionId, projectId }) => {
    setLoadingPreview(true);
    setError(null);
    try {
      const data = await previewTemplateApplication(ids.versionId, ids.projectId);
      const open = pendingStepIds(data.steps, data.steps.filter((s) => s.existing).map((s) => s.id));
      setPreview(data);
      setEpicId((prev) => (keep && data.epics.some((e) => e.id === prev) ? prev : defaultEpicId(data.epics)));
      setSelected((prev) => new Set(keep ? open.filter((id) => prev.has(id)) : open));
      setStep(3);
    } catch (err) {
      const message = actionErrorMessage(err, tr("khongTaiDuocXemTruoc"));
      // Mở sẵn từ hồ sơ: chưa có màn chọn nào để quay lại → báo lỗi tải ở thân hộp.
      if (preset && !keep) setLoadError(message);
      else setError(message);
    } finally {
      setLoadingPreview(false);
    }
  };

  useEffect(() => {
    let alive = true;
    if (preset) {
      listProcessTemplates()
        .then((cat) => {
          if (!alive) return;
          setCatalog(cat);
          const template = cat.templates.find((t) => t.name === preset.templateName);
          if (!template) {
            setLoadError(tr("chuaCoMauTrongThuVien", { name: preset.templateName }));
            return;
          }
          setVersionId(template.versionId);
          void loadPreview(false, { versionId: template.versionId, projectId: preset.projectId });
        })
        .catch((err: unknown) => {
          if (alive) setLoadError(actionErrorMessage(err, tr("khongTaiDuocDanhSach")));
        });
      return () => {
        alive = false;
      };
    }
    Promise.all([listProcessTemplates(), listTemplateCustomers(), listTemplateProjects(null)])
      .then(([cat, cus, prj]) => {
        if (!alive) return;
        setCatalog(cat);
        setCustomers(cus);
        if (projectsRequest.current === 0) setProjects(prj);
      })
      .catch((err: unknown) => {
        if (alive) setLoadError(actionErrorMessage(err, tr("khongTaiDuocDanhSach")));
      });
    return () => {
      alive = false;
    };
    // Chỉ chạy 1 lần khi mở hộp (preset cố định trong suốt lần mở).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shownTemplates = useMemo(() => (catalog ? filterTemplatesByCategory(catalog.templates, categoryId) : []), [catalog, categoryId]);
  const pending = useMemo(() => (preview ? pendingStepIds(preview.steps, preview.steps.filter((s) => s.existing).map((s) => s.id)) : []), [preview]);
  const selectedCount = pending.filter((id) => selected.has(id)).length;

  const close = () => {
    if (!submitting) onClose();
  };

  const changeCategory = (value: string) => {
    setCategoryId(value);
    // Mẫu đang chọn không còn trong bộ lọc → bỏ chọn.
    if (catalog && !filterTemplatesByCategory(catalog.templates, value).some((t) => t.versionId === versionId)) setVersionId("");
  };

  const changeCustomer = (value: string) => {
    const request = ++projectsRequest.current;
    setCustomerId(value);
    setProjectId("");
    setProjects(null);
    setError(null);
    // Đổi khách nhanh: chỉ nhận kết quả của lần chọn mới nhất (danh sách của khách cũ về muộn thì bỏ).
    listTemplateProjects(value === NO_CUSTOMER ? null : value)
      .then((rows) => {
        if (request === projectsRequest.current) setProjects(rows);
      })
      .catch((err: unknown) => {
        if (request !== projectsRequest.current) return;
        setProjects([]);
        setError(actionErrorMessage(err, tr("khongTaiDuocDanhSach2")));
      });
  };

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const submit = async () => {
    if (!preview) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await applyTemplate({
        versionId: preview.template.versionId,
        projectId: preview.project.id,
        epicId,
        customerId: customerId === NO_CUSTOMER ? null : customerId,
        startDate,
        stepIds: pending.filter((id) => selected.has(id)),
        commerceRecordId: preset?.commerceRecordId ?? null,
      });
      setResult(res);
      toast.success(tr("daTaoViec", { created: res.created }));
      router.refresh();
    } catch (err) {
      setError(actionErrorMessage(err, tr("khongTaoDuocViec")));
    } finally {
      setSubmitting(false);
    }
  };

  const back = () => {
    setError(null);
    setStep((s) => (s === 3 ? 2 : 1));
  };

  const blocked = !preview || !!preview.blocker || preview.epics.length === 0;
  const canSubmit = canSubmitApply({ epicId, selectedCount, pendingCount: pending.length, startDate, blocked, submitting });

  let body: ReactNode;
  let primary: ReactNode = null;
  if (result && preview) {
    body = (
      <div data-apply-template-done className="flex flex-col items-center gap-2 py-6 text-center">
        <CheckCircle2 size={28} className="text-emerald-600" aria-hidden />
        <p className="text-[15px] font-semibold text-slate-900">{tr("daTaoViec", { created: result.created })}</p>
        <p className={MUTED}>{result.codes.filter(Boolean).join(", ")}</p>
        <Link href={projectHref(result.spaceId, result.projectId)} onClick={onClose} className={cn(SUBMIT_BUTTON, "mt-2")}>
          {tr("moDuAn", { name: preview.project.name })}
        </Link>
      </div>
    );
  } else if (loadError) {
    body = (
      <p role="alert" className={ALERT_ERROR}>
        {loadError}
      </p>
    );
  } else if (!catalog || (step === 3 && !preview)) {
    body = <p className={MUTED}>{tr("dangTai")}</p>;
  } else if (step === 1) {
    body = <TemplateStep catalog={catalog} categoryId={categoryId} onCategory={changeCategory} versionId={versionId} onPick={setVersionId} />;
    primary = (
      <button type="button" disabled={!versionId || !shownTemplates.some((t) => t.versionId === versionId)} onClick={() => setStep(2)} className={SUBMIT_BUTTON}>
        {tr("tiep")}
      </button>
    );
  } else if (step === 2) {
    body = (
      <TargetStep
        customers={customers}
        customerId={customerId}
        onCustomer={changeCustomer}
        projects={projects}
        projectId={projectId}
        onProject={(v) => {
          setProjectId(v);
          setError(null);
        }}
        currentSpaceId={currentSpaceId}
      />
    );
    primary = (
      <button type="button" disabled={!projectId || loadingPreview} onClick={() => void loadPreview(false)} className={SUBMIT_BUTTON}>
        {loadingPreview ? tr("dangTai") : tr("xemTruoc")}
      </button>
    );
  } else if (preview) {
    body = (
      <PreviewStep
        preview={preview}
        customerLabel={preset?.customer?.label ?? null}
        epicId={epicId}
        onEpic={setEpicId}
        startDate={startDate}
        onStartDate={setStartDate}
        selected={selected}
        onToggle={toggle}
        disabled={submitting}
      />
    );
    primary = (
      <button type="button" data-apply-template-submit disabled={!canSubmit} onClick={() => void submit()} className={SUBMIT_BUTTON}>
        {pending.length === 0 ? tr("daDuViec") : submitting ? tr("dangTaoViec") : tr("taoSoViec", { count: selectedCount })}
      </button>
    );
  }

  return (
    <GoalModal
      open
      title={tr("apMauQuyTrinh")}
      subtitle={tr("chonMauXemTruocRoi")}
      onClose={close}
      width="max-w-2xl"
      footer={
        result ? (
          <div className="ml-auto">
            <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
              {tr("dong")}
            </button>
          </div>
        ) : (
          <div className="ml-auto flex gap-2">
            <button type="button" data-apply-template-cancel onClick={close} disabled={submitting} className={SECONDARY_BUTTON}>
              {tr("huy")}
            </button>
            {step > 1 && !preset && (
              <button type="button" onClick={back} disabled={submitting || loadingPreview} className={SECONDARY_BUTTON}>
                {tr("quayLai")}
              </button>
            )}
            {primary}
          </div>
        )
      }
    >
      <div data-apply-template className="space-y-4">
        {!result && <Stepper step={step} />}
        {body}
        {error && (
          <div role="alert" className={cn(ALERT_ERROR, "flex flex-wrap items-center justify-between gap-2")}>
            <span>{error}</span>
            {step === 3 && preview && (
              <button type="button" onClick={() => void loadPreview(true)} disabled={loadingPreview} className={cn("text-[13px] font-medium text-blue-700 underline", FOCUS)}>
                {tr("taiLaiXemTruoc")}
              </button>
            )}
          </div>
        )}
      </div>
    </GoalModal>
  );
}

/** Nút "Áp mẫu quy trình" + hộp thoại (chỉ ở trang danh sách Dự án). */
export function ApplyTemplateButton({ currentSpaceId }: { currentSpaceId: string }) {
  const tr = useTranslations("components.projects.applyTemplateDialog");
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        data-apply-template-open
        onClick={() => setOpen(true)}
        className={cn(
          "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-[13px] font-semibold text-slate-800 transition-colors hover:border-blue-300 hover:text-blue-700",
          FOCUS,
        )}
      >
        <ClipboardList size={15} aria-hidden />
        {tr("apMauQuyTrinh")}
      </button>
      {open && <ApplyTemplateDialog currentSpaceId={currentSpaceId} onClose={() => setOpen(false)} />}
    </>
  );
}
