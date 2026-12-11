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
import {
  ALL_CATEGORIES,
  NEW_EPIC,
  appliedNotice,
  applyBulkPic,
  canSubmitApply,
  customerOptionLabel,
  customerProjectsHref,
  defaultEpicChoice,
  filterTemplatesByCategory,
  formatYmd,
  groupSteps,
  initialAssignees,
  pendingStepIds,
  stepDueDate,
  stepsMissingPic,
} from "@/lib/process-templates/apply-model";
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

// Hộp "Áp mẫu quy trình" (OGS-67): B1 chọn mẫu (lọc Service Category) → B2 chọn khách (bắt buộc) rồi dự án của khách trong Clients →
// B3 xem trước (nhóm việc có sẵn / tạo mới theo tên mẫu, Ngày bắt đầu, PIC từng việc + đổi hàng loạt, bỏ tích việc) → "Tạo n việc".
// OGS-131: không bao giờ hiện dự án / space OGS AI OS; PIC mặc định người phụ trách khách → người đang áp mẫu. Hủy ở bước nào cũng chỉ
// đóng hộp, không ghi gì. Lỗi server hiện ngay trong hộp và giữ nguyên lựa chọn. Luật: src/lib/process-templates/apply-model.ts.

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

function projectOptions(projects: readonly TemplateProjectOption[]): CustomSelectOption[] {
  // Chỉ dự án khách trong Clients (OGS-131) — xếp theo mã PRJ rồi tên.
  const sorted = [...projects].sort((a, b) => (a.code ?? "~").localeCompare(b.code ?? "~", "vi") || a.name.localeCompare(b.name, "vi"));
  return sorted.map((p) => ({ value: p.id, label: p.code ? `${p.code} · ${p.name}` : p.name }));
}

function TargetStep({
  customers,
  customerId,
  onCustomer,
  customerLocked,
  projects,
  projectId,
  onProject,
}: {
  customers: readonly TemplateCustomerOption[];
  customerId: string;
  onCustomer: (v: string) => void;
  /** Mở từ hồ sơ khách / hồ sơ Commerce: khách chọn sẵn, không đổi. */
  customerLocked: boolean;
  projects: readonly TemplateProjectOption[] | null;
  projectId: string;
  onProject: (v: string) => void;
}) {
  const tr = useTranslations("components.projects.applyTemplateDialog");
  const customerOptions: CustomSelectOption[] = customers.map((c) => ({ value: c.id, label: customerOptionLabel(c) }));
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
            placeholder={tr("chonKhachHang")}
            alwaysSearchable
            disabled={customerLocked}
            emptyText={tr("khongTimThayKhach")}
          />
        )}
      </SelectField>
      <SelectField label={tr("duAn")}>
        {(id) =>
          !customerId ? (
            <p data-apply-template-pick-customer className={MUTED}>{tr("chonKhachTruoc")}</p>
          ) : projects === null ? (
            <p className={MUTED}>{tr("dangTaiDuAn")}</p>
          ) : projects.length === 0 ? (
            <div data-apply-template-no-project className={cn(MUTED, "rounded-lg border border-dashed border-slate-200 px-3 py-3 text-center")}>
              <p>{tr("khachChuaCoDuAnXem")}</p>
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
              options={projectOptions(projects)}
              placeholder={tr("chonDuAn")}
              alwaysSearchable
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
  pic,
  onPic,
  picOptions,
  startDate,
  checked,
  onToggle,
  disabled,
}: {
  step: TemplatePreviewStep;
  /** PIC đang chọn cho dòng ("" = Chưa giao). */
  pic: string;
  onPic: (v: string) => void;
  picOptions: CustomSelectOption[];
  startDate: string;
  checked: boolean;
  onToggle: () => void;
  disabled: boolean;
}) {
  const tr = useTranslations("components.projects.applyTemplateDialog");
  const exists = step.existing !== null;
  const due = startDate ? formatYmd(stepDueDate(startDate, step.offsetDays)) : "—";
  return (
    <li data-apply-template-step={step.stepKey} className={cn("flex flex-wrap items-start gap-x-3 gap-y-2 px-3 py-2 sm:flex-nowrap", exists && "bg-slate-50")}>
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
        <p className="mt-0.5 text-[12px] tabular-nums text-slate-600">
          {tr("han", { due })} <span className="text-slate-500">{tr("ngay", { offsetDays: step.offsetDays })}</span>
        </p>
      </div>
      {step.existing ? (
        <span data-apply-template-existing className="shrink-0 rounded-md bg-emerald-50 px-2 py-0.5 text-[12px] font-medium text-emerald-700">
          {tr("daCo", { code: step.existing.code })}
        </span>
      ) : (
        // PIC sửa được từng dòng (góp ý 11/12) — cả trên điện thoại (xuống dòng dưới tiêu đề).
        <div data-apply-template-step-pic className="w-full pl-7 sm:w-48 sm:shrink-0 sm:pl-0">
          <CustomSelect
            aria-label={tr("picCuaViec", { title: step.title })}
            size="sm"
            value={pic}
            onChange={onPic}
            options={picOptions}
            alwaysSearchable
            emptyText={tr("khongCoAiKhop")}
            disabled={disabled || !checked}
          />
        </div>
      )}
    </li>
  );
}

function PreviewStep({
  preview,
  customerLabel,
  epicId,
  onEpic,
  assignees,
  onAssignee,
  bulkPic,
  onBulkPic,
  missingPicCount,
  startDate,
  onStartDate,
  selected,
  selectedCount,
  onToggle,
  disabled,
}: {
  preview: TemplatePreview;
  /** Khách sẽ gắn vào việc. */
  customerLabel: string | null;
  epicId: string;
  onEpic: (v: string) => void;
  /** PIC từng việc (stepId → userId, "" = Chưa giao) — mặc định người phụ trách khách / người áp mẫu (OGS-131), sửa được từng dòng. */
  assignees: Readonly<Record<string, string>>;
  onAssignee: (stepId: string, picId: string) => void;
  /** Đổi PIC hàng loạt cho các việc đang tích. */
  bulkPic: string;
  onBulkPic: (v: string) => void;
  /** Số việc đang tích cần PIC mà chưa có → nút tạo khoá. */
  missingPicCount: number;
  startDate: string;
  onStartDate: (v: string) => void;
  selected: ReadonlySet<string>;
  selectedCount: number;
  onToggle: (id: string) => void;
  disabled: boolean;
}) {
  const tr = useTranslations("components.projects.applyTemplateDialog");
  const startId = useId();
  const tlLibText = useTranslations("common.libText");
  const bulkLabelId = useId();
  const notice = appliedNotice(preview.template.name, preview.template.version, preview.existingCount, preview.steps.length) === null
    ? null
    : tr("daApMau", { name: preview.template.name, version: preview.template.version, existing: preview.existingCount, total: preview.steps.length });
  const groups = groupSteps(preview.steps);
  const people = preview.lead && !preview.members.some((m) => m.id === preview.lead?.id) ? [preview.lead, ...preview.members] : preview.members;
  const personOptions: CustomSelectOption[] = people.map((m) => ({ value: m.id, label: m.name }));
  const rowOptions: CustomSelectOption[] = [{ value: "", label: tlLibText("PIC_EMPTY_LABEL") }, ...personOptions];
  const epicOptions: CustomSelectOption[] = [
    ...preview.epics.map((e) => ({ value: e.id, label: e.label })),
    ...(preview.canCreateEpic ? [{ value: NEW_EPIC, label: tr("taoNhomViecMoi", { name: preview.template.name }) }] : []),
  ];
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
            epicOptions.length === 0 ? (
              <p data-apply-template-no-epic role="alert" className={ALERT_ERROR}>
                {tr("duAnChuaCoEpic")}
              </p>
            ) : (
              <CustomSelect aria-labelledby={id} value={epicId} onChange={onEpic} options={epicOptions} disabled={disabled} />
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
      <div className="min-w-0 space-y-1.5" data-apply-template-pic data-lead-source={preview.leadSource}>
        <span id={bulkLabelId} className={FIELD_LABEL}>
          {tr("doiPicHangLoat")}
        </span>
        <div data-apply-template-bulk-pic>
          <CustomSelect
            aria-labelledby={bulkLabelId}
            value={bulkPic}
            onChange={onBulkPic}
            options={personOptions}
            placeholder={tr("chonPicChoViecDaTich", { count: selectedCount })}
            alwaysSearchable
            emptyText={tr("khongCoAiKhop")}
            disabled={disabled || selectedCount === 0}
          />
        </div>
        <p className="text-[12px] text-slate-600">
          {preview.leadSource === "customer" && preview.lead
            ? tr("picMacDinhKhach", { name: preview.lead.name })
            : preview.leadSource === "applier" && preview.lead
              ? tr("picMacDinhBan", { name: preview.lead.name })
              : tr("khachChuaCoNguoiPhuTrach")}
        </p>
        {missingPicCount > 0 && (
          <p role="alert" data-apply-template-pic-required className="text-[12px] font-medium text-amber-800">
            {tr("conViecChuaCoPic", { count: missingPicCount })}
          </p>
        )}
      </div>
      <div className="space-y-3">
        {groups.map((g) => (
          <section key={g.name} aria-label={g.name}>
            <h3 className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-slate-500">{g.name}</h3>
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {g.steps.map((s) => (
                <StepRow
                  key={s.id}
                  step={s}
                  pic={assignees[s.id] ?? ""}
                  onPic={(v) => onAssignee(s.id, v)}
                  picOptions={rowOptions}
                  startDate={startDate}
                  checked={selected.has(s.id)}
                  onToggle={() => onToggle(s.id)}
                  disabled={disabled}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

/**
 * Mở hộp đã chọn sẵn mẫu + khách (+ dự án) — nút "Áp checklist" ở hồ sơ Commerce (OGS-80 / OGS-82). Dự án của hồ sơ là dự án khách
 * trong Clients → vào thẳng bước Xem trước; không phải (vd dự án OGS AI OS, hồ sơ chưa có dự án) → bước Khách & dự án để chọn dự án
 * của khách (OGS-131). Không quay lại bước chọn mẫu được.
 */
export interface ApplyTemplatePreset {
  /** Tên mẫu trong thư viện (áp phiên bản mới nhất). */
  templateName: string;
  customer: { id: string; label: string } | null;
  projectId?: string | null;
  /** Hồ sơ Commerce gốc — server cho áp khi khách chưa gắn dự án nếu hồ sơ khớp đúng khách + dự án. */
  commerceRecordId?: string;
}

export function ApplyTemplateDialog({
  onClose,
  preset,
  customer: fixedCustomer,
}: {
  /** Không còn dùng để xếp dự án (chỉ dự án Clients) — giữ để nơi gọi cũ không phải đổi. */
  currentSpaceId?: string;
  onClose: () => void;
  preset?: ApplyTemplatePreset;
  /** Mở từ hồ sơ khách (tab Dự án & Việc — OGS-131): khách chọn sẵn, không đổi; vẫn chọn mẫu + dự án. */
  customer?: { id: string };
}) {
  const tr = useTranslations("components.projects.applyTemplateDialog");
  const router = useRouter();
  const lockedCustomerId = preset?.customer?.id ?? fixedCustomer?.id ?? null;
  // Mở sẵn từ hồ sơ: "Đang tải…" tới khi biết vào bước nào (Xem trước / chọn dự án), không hiện bước chọn mẫu.
  const [step, setStep] = useState<Step>(preset ? 3 : 1);
  const [catalog, setCatalog] = useState<TemplateCatalog | null>(null);
  const [customers, setCustomers] = useState<TemplateCustomerOption[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState(ALL_CATEGORIES);
  const [versionId, setVersionId] = useState("");
  const [customerId, setCustomerId] = useState(lockedCustomerId ?? "");
  const [projects, setProjects] = useState<TemplateProjectOption[] | null>(null);
  const [projectId, setProjectId] = useState("");
  const [targetNotice, setTargetNotice] = useState<string | null>(null);
  const [preview, setPreview] = useState<TemplatePreview | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [epicId, setEpicId] = useState("");
  const [assignees, setAssignees] = useState<Record<string, string>>({});
  const [bulkPic, setBulkPic] = useState("");
  const [startDate, setStartDate] = useState(() => vnToday());
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ApplyTemplateResult | null>(null);
  /** Số lần đổi khách — để bỏ danh sách dự án về muộn của lần chọn cũ. */
  const projectsRequest = useRef(0);

  /** Tải xem trước; `keep` = tải lại sau lỗi (giữ nhóm việc / PIC / việc đã tích nếu còn hợp lệ). */
  const loadPreview = async (
    keep: boolean,
    ids: { versionId: string; projectId: string; customerId: string } = { versionId, projectId, customerId },
  ) => {
    setLoadingPreview(true);
    setError(null);
    try {
      const data = await previewTemplateApplication(ids.versionId, ids.projectId, ids.customerId || null);
      const open = pendingStepIds(data.steps, data.steps.filter((s) => s.existing).map((s) => s.id));
      const epicValues = new Set([...data.epics.map((e) => e.id), ...(data.canCreateEpic ? [NEW_EPIC] : [])]);
      const people = new Set(data.members.map((m) => m.id).concat(data.lead ? [data.lead.id] : []));
      const fresh = initialAssignees(data.steps, data.lead?.id);
      setPreview(data);
      setEpicId((prev) => (keep && epicValues.has(prev) ? prev : defaultEpicChoice(data.epics, data.template.name, data.canCreateEpic)));
      // PIC từng dòng: mặc định người phụ trách khách → người áp mẫu; tải lại sau lỗi thì giữ người đã chọn (còn là thành viên).
      setAssignees((prev) =>
        keep ? Object.fromEntries(Object.entries(fresh).map(([id, v]) => [id, id in prev && (prev[id] === "" || people.has(prev[id])) ? prev[id] : v])) : fresh,
      );
      if (!keep) setBulkPic("");
      setSelected((prev) => new Set(keep ? open.filter((id) => prev.has(id)) : open));
      setStep(3);
    } catch (err) {
      const message = actionErrorMessage(err, tr("khongTaiDuocXemTruoc"));
      // Mở sẵn từ hồ sơ: chưa có màn chọn nào để quay lại → báo lỗi tải ở thân hộp.
      if (preset && !keep && step !== 2) setLoadError(message);
      else setError(message);
    } finally {
      setLoadingPreview(false);
    }
  };

  useEffect(() => {
    let alive = true;
    Promise.all([listProcessTemplates(), listTemplateCustomers(), lockedCustomerId ? listTemplateProjects(lockedCustomerId) : Promise.resolve(null)])
      .then(([cat, cus, prj]) => {
        if (!alive) return;
        setCatalog(cat);
        setCustomers(cus);
        if (prj && projectsRequest.current === 0) setProjects(prj);
        if (!preset) return;
        const template = cat.templates.find((t) => t.name === preset.templateName);
        if (!template) {
          setLoadError(tr("chuaCoMauTrongThuVien", { name: preset.templateName }));
          return;
        }
        setVersionId(template.versionId);
        const presetProject = preset.projectId && prj?.some((p) => p.id === preset.projectId) ? preset.projectId : null;
        if (preset.customer && presetProject) {
          setProjectId(presetProject);
          void loadPreview(false, { versionId: template.versionId, projectId: presetProject, customerId: preset.customer.id });
          return;
        }
        // Dự án của hồ sơ không phải dự án khách trong Clients (vd OGS AI OS) / chưa có → chọn dự án của khách.
        if (preset.projectId) setTargetNotice(tr("duAnHoSoKhongThuocClients"));
        if (prj?.length === 1) setProjectId(prj[0].id);
        setStep(2);
      })
      .catch((err: unknown) => {
        if (alive) setLoadError(actionErrorMessage(err, tr("khongTaiDuocDanhSach")));
      });
    return () => {
      alive = false;
    };
    // Chỉ chạy 1 lần khi mở hộp (preset / khách cố định trong suốt lần mở).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shownTemplates = useMemo(() => (catalog ? filterTemplatesByCategory(catalog.templates, categoryId) : []), [catalog, categoryId]);
  const pending = useMemo(() => (preview ? pendingStepIds(preview.steps, preview.steps.filter((s) => s.existing).map((s) => s.id)) : []), [preview]);
  const selectedIds = pending.filter((id) => selected.has(id));
  const selectedCount = selectedIds.length;

  const close = () => {
    if (!submitting) onClose();
  };

  const changeCategory = (value: string) => {
    setCategoryId(value);
    // Mẫu đang chọn không còn trong bộ lọc → bỏ chọn.
    if (catalog && !filterTemplatesByCategory(catalog.templates, value).some((t) => t.versionId === versionId)) setVersionId("");
  };

  const changeCustomer = (value: string) => {
    if (lockedCustomerId) return;
    const request = ++projectsRequest.current;
    setCustomerId(value);
    setProjectId("");
    setProjects(null);
    setTargetNotice(null);
    setError(null);
    if (!value) return;
    // Đổi khách nhanh: chỉ nhận kết quả của lần chọn mới nhất (danh sách của khách cũ về muộn thì bỏ).
    listTemplateProjects(value)
      .then((rows) => {
        if (request !== projectsRequest.current) return;
        setProjects(rows);
        if (rows.length === 1) setProjectId(rows[0].id);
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

  const changeBulkPic = (value: string) => {
    setBulkPic(value);
    setAssignees((prev) => applyBulkPic(prev, selectedIds, value));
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
        customerId: customerId || null,
        startDate,
        stepIds: selectedIds,
        assignees: Object.fromEntries(selectedIds.map((id) => [id, assignees[id] || null])),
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

  const firstStep: Step = preset ? 2 : 1;
  const back = () => {
    setError(null);
    setStep((s) => (s === 3 ? 2 : 1));
  };

  const missingPic = preview ? stepsMissingPic(preview.steps, selectedIds, assignees).length : 0;
  const noEpic = !!preview && preview.epics.length === 0 && !preview.canCreateEpic;
  const blocked = !preview || !!preview.blocker || noEpic || missingPic > 0;
  const canSubmit = canSubmitApply({ epicId, selectedCount, pendingCount: pending.length, startDate, blocked, submitting });
  const customerLabel = (() => {
    const c = customers.find((x) => x.id === customerId);
    return c ? customerOptionLabel(c) : (preset?.customer?.label ?? null);
  })();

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
      <div className="space-y-3">
        {targetNotice && (
          <p data-apply-template-target-notice className={ALERT_WARN}>
            {targetNotice}
          </p>
        )}
        <TargetStep
          customers={customers}
          customerId={customerId}
          onCustomer={changeCustomer}
          customerLocked={!!lockedCustomerId}
          projects={projects}
          projectId={projectId}
          onProject={(v) => {
            setProjectId(v);
            setError(null);
          }}
        />
      </div>
    );
    primary = (
      <button type="button" disabled={!customerId || !projectId || loadingPreview} onClick={() => void loadPreview(false)} className={SUBMIT_BUTTON}>
        {loadingPreview ? tr("dangTai") : tr("xemTruoc")}
      </button>
    );
  } else if (preview) {
    body = (
      <PreviewStep
        preview={preview}
        customerLabel={customerLabel}
        epicId={epicId}
        onEpic={setEpicId}
        assignees={assignees}
        onAssignee={(id, v) => setAssignees((prev) => ({ ...prev, [id]: v }))}
        bulkPic={bulkPic}
        onBulkPic={changeBulkPic}
        missingPicCount={missingPic}
        startDate={startDate}
        onStartDate={setStartDate}
        selected={selected}
        selectedCount={selectedCount}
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
            {step > firstStep && !loadError && catalog && (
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

/**
 * Nút "Áp mẫu quy trình" + hộp thoại — trang danh sách Dự án của Clients, trang Commerce Operations, hồ sơ khách (tab Dự án & Việc,
 * `customer` = khách chọn sẵn). Mọi thành viên Clients có quyền tạo việc dùng được (OGS-131).
 */
export function ApplyTemplateButton({ customer, className }: { currentSpaceId?: string; customer?: { id: string }; className?: string }) {
  const tr = useTranslations("components.projects.applyTemplateDialog");
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        data-apply-template-open
        onClick={() => setOpen(true)}
        className={
          className ??
          cn(
            "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-[13px] font-semibold text-slate-800 transition-colors hover:border-blue-300 hover:text-blue-700",
            FOCUS,
          )
        }
      >
        <ClipboardList size={15} aria-hidden />
        {tr("apMauQuyTrinh")}
      </button>
      {open && <ApplyTemplateDialog customer={customer} onClose={() => setOpen(false)} />}
    </>
  );
}
