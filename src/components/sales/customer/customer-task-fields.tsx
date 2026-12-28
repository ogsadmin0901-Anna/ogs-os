"use client";

// Các ô của form "Tạo task" gắn khách (OGS-61) — dùng chung cho hộp thoại Tạo task ở tab "Dự án & Việc" / nút Tạo nhanh và task follow up
// của tương tác (OGS-65, bắt buộc PIC + Hạn). OGS-150: nơi lưu cố định là space Clients của khách, loại cố định là Task → KHÔNG có ô Space,
// ô Loại. Khách (chỉ đọc) · Dự án của khách trong Clients (tuỳ chọn; đúng 1 dự án thì chọn sẵn — OGS-163: không còn ô Nhóm việc, máy chủ
// gắn task vào Epic chung của dự án) · Tên · Mô tả · Người làm · Hạn ngày giờ GMT+7 · mục "Thêm thông tin" giống hộp Tạo nhanh (OGS-35). Clients không dùng được (chưa có loại Task /
// không có quyền) → hiện lỗi rõ, không cho lưu. Luật thuần: src/lib/crm/customer-task-target-model.ts.
// Dữ liệu form nằm ở nơi gọi (draft + setDraft) để nơi gọi gửi cùng thao tác lưu của mình.

import { useEffect, useId, useMemo, useRef, useState, type Dispatch, type Ref, type SetStateAction } from "react";
import { LoaderCircle } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { RichTextEditor } from "@/components/rich-text-editor";
import { EmptyOptionAvatar, personOptions } from "@/components/ui/person-option";
import { FOCUS_RING } from "@/components/sales/customer/customer-styles";
import { getCustomerTaskTarget } from "@/actions/crm-customer-work";
import {
  listQuickCreateCustomerTargets,
  listQuickCreateSpaceOptions,
  type QuickCreateBrandOption,
  type QuickCreateSpaceOptions,
} from "@/actions/quick-create";
import { BrandPicker, type BrandPickerHandle } from "@/components/quick-create/brand-picker";
import { actionErrorMessage } from "@/lib/action-error";
import { parseVnDateTimeInput } from "@/lib/crm/customer-work-model";
import { clientsProjects, defaultCustomerTaskProjectId } from "@/lib/crm/customer-task-target-model";
import { quickCreateDescription } from "@/lib/quick-create/quick-create-model";
import { WORK_ITEM_TITLE_MAX } from "@/lib/work-item-title";
import { cn } from "@/lib/utils";
import { fromVnLocalInput } from "@/lib/vn-datetime-input";
import {
  EMPTY_QUICK_CREATE_EXTRA,
  QuickCreateExtraFields,
  quickCreateExtraBlocked,
  type QuickCreateExtra,
} from "@/components/quick-create/quick-create-extra-fields";
import { useTranslations } from "next-intl";
import { compactAssignee, isCompactWorkItem } from "@/lib/work-item-compact-form-model";
import type { Translate } from "@/i18n/translate";

export const TASK_INPUT =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 placeholder:text-slate-500 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:opacity-60";
export const TASK_LABEL = "mb-1.5 block text-[13px] font-semibold text-slate-900";

const NO_PROJECT = "";
type Loadable<T> = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; value: T };

export interface CustomerTaskProject {
  id: string;
  name: string;
  spaceId: string;
  spaceName: string;
}

export interface CustomerTaskDraft {
  projectId: string;
  /** OGS-171: Nhãn của khách + Dịch vụ — đều tuỳ chọn (OGS-354: việc của khách tạo được khi khách chưa có / không chọn Nhãn). */
  brandId: string;
  /** OGS-332: form Tạo task của hồ sơ khách (`multiBrand`) — các nhãn đã tick, mỗi nhãn 1 task; [] = task không gắn nhãn. */
  brandIds: string[];
  serviceId: string;
  /** Loại Task của space Clients — form tự điền khi xác định được nơi lưu ("" = chưa xác định). */
  typeId: string;
  /** Lý do không lưu được vào Clients (chưa có loại Task / không có quyền…) — "" = không có. */
  targetError: string;
  title: string;
  description: string;
  assigneeId: string;
  /** "YYYY-MM-DDTHH:mm" GMT+7. */
  deadline: string;
  /** Mục "Thêm thông tin" (OGS-35) — ô Hạn (ngày) của mục này không dùng (đã có Hạn ngày giờ). */
  extra: QuickCreateExtra;
}

export function emptyCustomerTaskDraft(): CustomerTaskDraft {
  return {
    projectId: NO_PROJECT,
    brandId: "",
    brandIds: [],
    serviceId: "",
    typeId: "",
    targetError: "",
    title: "",
    description: "",
    assigneeId: "",
    deadline: "",
    extra: EMPTY_QUICK_CREATE_EXTRA,
  };
}

/** Bắt buộc PIC + Hạn (task follow up của tương tác). */
export interface TaskRequirements {
  assignee?: boolean;
  deadline?: boolean;
}

/** Ô của form Tạo task đang sai (OGS-327 — để báo đỏ đúng ô và cuộn tới). "target" = nơi lưu (Clients) chưa dùng được. */
export type CustomerTaskField = "target" | "brand" | "title" | "assignee" | "deadline" | "extra";
export interface CustomerTaskIssue {
  field: CustomerTaskField;
  message: string;
}

/** Lỗi đầu tiên (theo thứ tự trên màn) — null = đủ. Nơi lưu (Clients) lỗi → đúng câu lỗi đó; chưa có loại = đang xác định nơi lưu. */
export function customerTaskDraftIssue(tr: Translate, d: CustomerTaskDraft, req: TaskRequirements = {}): CustomerTaskIssue | null {
  if (d.targetError) return { field: "target", message: d.targetError };
  if (!d.typeId) return { field: "target", message: tr("dangXacDinhNoiLuu") };
  if (!d.title.trim()) return { field: "title", message: tr("nhapTenTask") };
  if (req.assignee && !d.assigneeId) return { field: "assignee", message: tr("chonPICNguoiLam") };
  const due = parseVnDateTimeInput(d.deadline);
  if (due === undefined) return { field: "deadline", message: tr("hanChuaDungDangNgay") };
  if (req.deadline && !due) return { field: "deadline", message: tr("chonHan") };
  if (quickCreateExtraBlocked(d.extra)) return { field: "extra", message: tr("nhapLyDoBiChan") };
  return null;
}

/** Lý do chưa lưu được (null = đủ). */
export function customerTaskDraftProblem(tr: Translate, d: CustomerTaskDraft, req: TaskRequirements = {}): string | null {
  return customerTaskDraftIssue(tr, d, req)?.message ?? null;
}

/** Draft → input của createCustomerTask / follow up của tương tác. Nơi lưu do máy chủ quyết (space Clients của khách). */
export function customerTaskDraftToInput(d: CustomerTaskDraft) {
  const due = parseVnDateTimeInput(d.deadline);
  return {
    typeId: d.typeId,
    title: d.title.trim(),
    description: quickCreateDescription(d.description),
    assigneeId: d.assigneeId || undefined,
    projectId: d.projectId || undefined,
    brandId: d.brandId || undefined,
    serviceId: d.serviceId || undefined,
    deadlineAt: due ? due.toISOString() : undefined,
    // OGS-35 — máy chủ kiểm điều kiện trạng thái (PIC / lý do bị chặn / minh chứng) và báo lỗi tiếng Việt.
    status: d.extra.status,
    priority: d.extra.priority,
    estimate: d.extra.estimate.trim() ? Number(d.extra.estimate) : undefined,
    collaboratorIds: d.extra.collaboratorIds.length ? d.extra.collaboratorIds : undefined,
    freelancerIds: d.extra.freelancerIds.length ? d.extra.freelancerIds : undefined,
    reviewerId: d.extra.reviewerId || undefined,
    inputLinks: d.extra.inputLinks.length ? d.extra.inputLinks : undefined,
    resultLinks: d.extra.resultLinks.length ? d.extra.resultLinks : undefined,
    blockedReason: d.extra.status === "BLOCKED" ? d.extra.blockedReason.trim() : undefined,
    remindUserIds: d.extra.remindUserIds.length ? d.extra.remindUserIds : undefined,
    remindAt: d.extra.remindAt ? fromVnLocalInput(d.extra.remindAt) : undefined,
  };
}

export function CustomerTaskFields({
  spaceId,
  customerId,
  customerName,
  projects,
  draft,
  setDraft,
  disabled = false,
  required = {},
  autoFocusTitle = false,
  issue = null,
  brandRef,
  multiBrand = false,
}: {
  /** Space CRM của khách ("Clients") — nơi lưu task. */
  spaceId: string;
  customerId: string;
  /** Có → hiện ô "Khách hàng" chỉ đọc. */
  customerName?: string;
  /** Dự án đã gắn khách (form chỉ hiện dự án nằm trong Clients). null = đang tải. */
  projects: readonly CustomerTaskProject[] | null;
  draft: CustomerTaskDraft;
  setDraft: Dispatch<SetStateAction<CustomerTaskDraft>>;
  disabled?: boolean;
  required?: TaskRequirements;
  autoFocusTitle?: boolean;
  /** OGS-327: đã bấm Tạo mà còn ô sai → báo đỏ dưới đúng ô đó (ô có `data-customer-task-field` để nơi gọi cuộn tới). */
  issue?: CustomerTaskIssue | null;
  /** OGS-327: nơi gọi đọc tên nhãn gõ dở chưa Lưu và tự lưu khi bấm Tạo. */
  brandRef?: Ref<BrandPickerHandle>;
  /** OGS-332: ô Nhãn tick nhiều nhãn (draft.brandIds) — chỉ form Tạo task của hồ sơ khách; task follow up của tương tác vẫn chọn 1. */
  multiBrand?: boolean;
}) {
  const tr = useTranslations("components.sales.customer.customerTaskFields");
  const nameId = useId();
  const deadlineId = useId();
  const projectLabelId = useId();
  const assigneeLabelId = useId();
  const serviceLabelId = useId();
  const tlArea = useTranslations("common.workArea");

  const [target, setTarget] = useState<Loadable<{ spaceId: string; spaceType: string; typeId: string }>>({ status: "loading" });
  const [options, setOptions] = useState<{ spaceId: string; state: Loadable<QuickCreateSpaceOptions> } | null>(null);
  const [showExtra, setShowExtra] = useState(false);
  /** Dự án form tự chọn (khách có đúng 1 dự án trong Clients) — chỉ chọn 1 lần khi mở form. */
  const autoProject = useRef(false);
  const set = (patch: Partial<CustomerTaskDraft>) => setDraft((d) => ({ ...d, ...patch }));

  // Nơi lưu = space Clients của khách + loại Task; lỗi (chưa có loại Task / không có quyền) → hiện lỗi, không cho lưu.
  useEffect(() => {
    let alive = true;
    setTarget({ status: "loading" });
    getCustomerTaskTarget(spaceId, customerId)
      .then((value) => {
        if (!alive) return;
        setTarget({ status: "ready", value });
        setDraft((d) => ({ ...d, typeId: value.typeId, targetError: "" }));
      })
      .catch((err: unknown) => {
        if (!alive) return;
        const message = actionErrorMessage(err, tr("khongXacDinhDuocNoiLuu"));
        setTarget({ status: "error", message });
        setDraft((d) => ({ ...d, typeId: "", targetError: message }));
      });
    return () => {
      alive = false;
    };
  }, [spaceId, customerId, setDraft, tr]);

  const targetSpaceId = target.status === "ready" ? target.value.spaceId : null;
  // Người làm / phối hợp / duyệt / nhắc: thành viên Clients.
  useEffect(() => {
    if (!targetSpaceId) return;
    let alive = true;
    const id = targetSpaceId;
    setOptions({ spaceId: id, state: { status: "loading" } });
    listQuickCreateSpaceOptions(id)
      .then((value) => alive && setOptions({ spaceId: id, state: { status: "ready", value } }))
      .catch((err: unknown) => alive && setOptions({ spaceId: id, state: { status: "error", message: actionErrorMessage(err) } }));
    return () => {
      alive = false;
    };
  }, [targetSpaceId]);

  // OGS-171: nhãn (chưa ẩn) + dịch vụ của khách trong Clients.
  const [catalog, setCatalog] = useState<{ key: string; brands: QuickCreateBrandOption[]; services: { id: string; label: string }[] } | null>(null);
  const catalogKey = targetSpaceId ? `${targetSpaceId}:${customerId}` : null;
  useEffect(() => {
    if (!targetSpaceId) return;
    let alive = true;
    const key = `${targetSpaceId}:${customerId}`;
    listQuickCreateCustomerTargets(targetSpaceId, customerId)
      .then((v) => alive && setCatalog({ key, brands: v.brands, services: v.services }))
      .catch(() => alive && setCatalog({ key, brands: [], services: [] }));
    return () => {
      alive = false;
    };
  }, [targetSpaceId, customerId]);
  const catalogReady = catalog && catalog.key === catalogKey ? catalog : null;

  // Chỉ dự án của khách nằm trong Clients.
  const projectList = useMemo(() => clientsProjects(projects ?? [], spaceId), [projects, spaceId]);

  // Khách có đúng 1 dự án trong Clients → chọn sẵn (1 lần, khi danh sách dự án đã tải).
  const projectsLoaded = projects !== null;
  useEffect(() => {
    if (!projectsLoaded || autoProject.current) return;
    autoProject.current = true;
    const id = defaultCustomerTaskProjectId(projectList);
    if (!id) return;
    setDraft((d) => (d.projectId ? d : { ...d, projectId: id }));
  }, [projectsLoaded, projectList, setDraft]);

  const memberState = targetSpaceId && options?.spaceId === targetSpaceId ? options.state : null;
  const members = useMemo(() => (memberState?.status === "ready" ? memberState.value.members : []), [memberState]);
  // OGS-375: ô Người làm — CEO / Quản lý thấy người cả công ty; ô phối hợp / duyệt / nhắc vẫn là thành viên Clients.
  const assignees = useMemo(
    () => (memberState?.status === "ready" ? (memberState.value.assignees ?? memberState.value.members) : []),
    [memberState],
  );
  // OGS-132: Task của staff (space CRM / người làm là người thật) → form gọn: ẩn "Giờ công dự kiến" và bỏ giá trị đã nhập.
  const compact = isCompactWorkItem(
    { typeName: "Task" },
    { type: target.status === "ready" ? target.value.spaceType : undefined },
    compactAssignee(draft.assigneeId, assignees),
  );
  const hasEstimate = !!draft.extra.estimate;
  useEffect(() => {
    if (compact && hasEstimate) setDraft((d) => ({ ...d, extra: { ...d.extra, estimate: "" } }));
  }, [compact, hasEstimate, setDraft]);
  const assigneeOptions = useMemo(
    () => [...(required.assignee ? [] : [{ value: "", label: tr("chuaGiao"), leading: <EmptyOptionAvatar /> }]), ...personOptions(assignees)],
    [assignees, required.assignee, tr],
  );
  const deadlineInvalid = parseVnDateTimeInput(draft.deadline) === undefined;
  const star = <span className="text-red-600">*</span>;
  const issueOf = (field: CustomerTaskField) => (issue?.field === field ? issue.message : null);
  const issueText = (field: CustomerTaskField) =>
    issueOf(field) && (
      <p role="alert" className="mt-1 text-[12px] font-medium text-red-700">
        {issueOf(field)}
      </p>
    );
  // Lỗi ở mục "Thêm thông tin" (vd thiếu lý do bị chặn) → mở mục đó ra.
  const extraIssue = issue?.field === "extra";
  useEffect(() => {
    if (extraIssue) setShowExtra(true);
  }, [extraIssue]);

  if (target.status === "loading")
    return (
      <p className="flex items-center gap-2 py-4 text-[13px] text-slate-500" role="status">
        <LoaderCircle size={14} className="animate-spin" aria-hidden /> {tr("dangTai")}
      </p>
    );
  if (target.status === "error")
    return (
      <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">
        <p className="font-semibold">{tr("chuaTaoDuocViecChoKhach")}</p>
        <p className="mt-0.5">{target.message}</p>
      </div>
    );

  return (
    <div className="space-y-4">
      {/* OGS-171: việc của khách luôn ở Không gian Clients (chỉ đọc). */}
      <div className="min-w-0" data-customer-task-area>
        <span className={TASK_LABEL}>{tr("khongGian")}</span>
        <p className="flex h-10 items-center truncate rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700">{tlArea("CLIENTS")}</p>
      </div>
      <div className={cn("grid gap-4", customerName !== undefined && "sm:grid-cols-2")}>
        {customerName !== undefined && (
          <div className="min-w-0">
            <span className={TASK_LABEL}>{tr("khachHang")}</span>
            <p className="flex h-10 items-center truncate rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700">{customerName}</p>
          </div>
        )}
        <div className="min-w-0">
          <span id={projectLabelId} className={TASK_LABEL}>
            {tr("duAn")}
          </span>
          <CustomSelect
            value={draft.projectId}
            onChange={(v) => set({ projectId: v })}
            options={[{ value: NO_PROJECT, label: tr("khongChonTaskFollowUp") }, ...projectList.map((p) => ({ value: p.id, label: p.name }))]}
            placeholder={projects === null ? tr("dangTai") : tr("khongChonTaskFollowUp")}
            aria-labelledby={projectLabelId}
            emptyText={tr("khongCoDuAnNao")}
            disabled={disabled || projects === null}
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <BrandPicker
          ref={brandRef}
          spaceId={targetSpaceId ?? spaceId}
          customerId={customerId}
          brands={catalogReady ? catalogReady.brands : null}
          {...(multiBrand
            ? { multiple: true as const, values: draft.brandIds, onChangeMany: (brandIds: string[]) => set({ brandIds }) }
            : { value: draft.brandId, onChange: (brandId: string) => set({ brandId }) })}
          onBrandAdded={(brand) =>
            setCatalog((c) => (c ? { ...c, brands: [...c.brands.filter((b) => b.id !== brand.id), brand].sort((a, b) => a.name.localeCompare(b.name, "vi")) } : c))
          }
          disabled={disabled}
          error={issueOf("brand")}
          placeholder={catalogReady ? undefined : tr("dangTai")}
        />
        <div className="min-w-0">
          <span id={serviceLabelId} className={TASK_LABEL}>
            {tr("dichVu")}
          </span>
          <CustomSelect
            value={draft.serviceId}
            onChange={(v) => set({ serviceId: v })}
            options={[{ value: "", label: tr("khongChonDichVu") }, ...(catalogReady?.services ?? []).map((sv) => ({ value: sv.id, label: sv.label }))]}
            placeholder={catalogReady ? tr("khongChonDichVu") : tr("dangTai")}
            aria-labelledby={serviceLabelId}
            alwaysSearchable
            emptyText={tr("khongCoAiKhop")}
            disabled={disabled || !catalogReady}
          />
        </div>
      </div>

      <div data-customer-task-field="title">
        <label htmlFor={nameId} className={TASK_LABEL}>
          {tr("ten")} {star}
        </label>
        <input
          id={nameId}
          value={draft.title}
          onChange={(e) => set({ title: e.target.value })}
          maxLength={WORK_ITEM_TITLE_MAX}
          required
          autoFocus={autoFocusTitle}
          placeholder={tr("tenTaskCanLam")}
          className={cn(TASK_INPUT, issueOf("title") && "border-red-400")}
          autoComplete="off"
          disabled={disabled}
          aria-invalid={issueOf("title") ? true : undefined}
        />
        {issueText("title")}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0" data-customer-task-field="assignee">
          <span id={assigneeLabelId} className={TASK_LABEL}>
            {required.assignee ? <>{tr("pICNguoiLam")} {star}</> : tr("nguoiLam")}
          </span>
          <div className={cn("rounded-lg", issueOf("assignee") && "ring-2 ring-red-400")}>
            <CustomSelect
              value={draft.assigneeId}
              onChange={(v) => set({ assigneeId: v })}
              options={assigneeOptions}
              placeholder={memberState?.status !== "ready" ? tr("dangTai") : required.assignee ? tr("chonPIC") : tr("chuaGiao")}
              aria-labelledby={assigneeLabelId}
              alwaysSearchable
              emptyText={tr("khongCoAiKhop")}
              disabled={disabled || memberState?.status !== "ready"}
            />
          </div>
          {memberState?.status === "error" && <p className="mt-1 text-[12px] text-red-700">{memberState.message}</p>}
          {issueText("assignee")}
        </div>
        <div className="min-w-0" data-customer-task-field="deadline">
          <label htmlFor={deadlineId} className={TASK_LABEL}>
            {tr("hanNgayGio")} {required.deadline && star} <span className="font-normal text-slate-500">GMT+7</span>
          </label>
          <input
            id={deadlineId}
            type="datetime-local"
            value={draft.deadline}
            onChange={(e) => set({ deadline: e.target.value })}
            disabled={disabled}
            required={required.deadline}
            aria-invalid={deadlineInvalid || !!issueOf("deadline")}
            className={cn(TASK_INPUT, "os-date-input", (deadlineInvalid || issueOf("deadline")) && "border-red-400")}
          />
          {deadlineInvalid ? <p className="mt-1 text-[12px] text-red-700">{tr("hanChuaDungDangNgay")}</p> : issueText("deadline")}
        </div>
      </div>

      <div>
        <span className={TASK_LABEL}>{tr("noiDung")}</span>
        <RichTextEditor value={draft.description} onChange={(v) => set({ description: v })} placeholder={tr("moTaTask")} upload={null} compact />
      </div>

      <div className={cn("rounded-lg border", extraIssue ? "border-red-400" : "border-slate-200")} data-customer-task-field="extra">
        <button
          type="button"
          onClick={() => setShowExtra((v) => !v)}
          aria-expanded={showExtra}
          className={cn("flex w-full items-center justify-between px-3 py-2 text-left text-[13px] font-semibold text-slate-700 hover:bg-slate-50", FOCUS_RING)}
        >
          <span>{tr("themThongTinTrangThai")}</span>
          <span aria-hidden className="text-slate-400">
            {showExtra ? "−" : "+"}
          </span>
        </button>
        {showExtra && (
          <div className="border-t border-slate-100 px-3 py-3">
            <QuickCreateExtraFields
              value={draft.extra}
              onChange={(extra) => set({ extra })}
              members={members}
              disabled={disabled}
              hideDeadline
              hideEstimate={compact}
            />
          </div>
        )}
        {extraIssue && <p role="alert" className="border-t border-red-100 px-3 py-1.5 text-[12px] font-medium text-red-700">{issue?.message}</p>}
      </div>
    </div>
  );
}
