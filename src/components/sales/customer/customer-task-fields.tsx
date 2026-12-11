"use client";

// Các ô của form "Tạo task" gắn khách (OGS-61) — dùng chung cho hộp thoại Tạo task ở tab "Dự án & Việc" và task follow up của tương tác
// (OGS-65, bắt buộc PIC + Hạn). Khách (chỉ đọc) · Dự án đã gắn khách (tuỳ chọn) → Nhóm việc (Epic) · hoặc Space (mặc định space CRM của
// khách khi được tạo ở đó) · Loại (User Story / Task) · Tên · Mô tả · Người làm · Hạn ngày giờ GMT+7 · mục "Thêm thông tin" giống hộp
// Tạo nhanh (trạng thái, ưu tiên, phối hợp, người duyệt, link, nhắc việc — OGS-35; máy chủ kiểm PIC / lý do bị chặn / minh chứng).
// Dữ liệu form nằm ở nơi gọi (draft + setDraft) để nơi gọi gửi cùng thao tác lưu của mình.

import { useEffect, useId, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { LoaderCircle } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { RichTextEditor } from "@/components/rich-text-editor";
import { EmptyOptionAvatar, personOptions } from "@/components/ui/person-option";
import { FOCUS_RING } from "@/components/sales/customer/customer-styles";
import { listCustomerProjectEpics, type CustomerProjectEpic } from "@/actions/crm-customer-work";
import { listQuickCreateSpaceOptions, listQuickCreateSpaces, type QuickCreateSpaceOptions } from "@/actions/quick-create";
import { actionErrorMessage } from "@/lib/action-error";
import { parseVnDateTimeInput } from "@/lib/crm/customer-work-model";
import { initialQuickCreateTypeId, quickCreateDescription, type QuickCreateSpace } from "@/lib/quick-create/quick-create-model";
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
  epicId: string;
  /** Space chọn tay (khi không chọn dự án). */
  pickedSpaceId: string;
  typeId: string;
  title: string;
  description: string;
  assigneeId: string;
  /** "YYYY-MM-DDTHH:mm" GMT+7. */
  deadline: string;
  /** Mục "Thêm thông tin" (OGS-35) — ô Hạn (ngày) của mục này không dùng (đã có Hạn ngày giờ). */
  extra: QuickCreateExtra;
}

export function emptyCustomerTaskDraft(defaultSpaceId = "", title = ""): CustomerTaskDraft {
  return { projectId: NO_PROJECT, epicId: "", pickedSpaceId: defaultSpaceId, typeId: "", title, description: "", assigneeId: "", deadline: "", extra: EMPTY_QUICK_CREATE_EXTRA };
}

/** Bắt buộc PIC + Hạn (task follow up của tương tác). */
export interface TaskRequirements {
  assignee?: boolean;
  deadline?: boolean;
}

/** Lý do chưa lưu được (null = đủ). typeId rỗng = chưa có space đích hợp lệ (space không có quyền tạo → không có loại). */
export function customerTaskDraftProblem(tr: Translate, d: CustomerTaskDraft, req: TaskRequirements = {}): string | null {
  if (d.projectId && !d.epicId) return tr("chonNhomViecEpicCua");
  // Loại tự chọn khi space đích hợp lệ → chưa có loại = chưa chọn space (hoặc không có quyền tạo ở space của dự án).
  if (!d.typeId) return d.projectId ? tr("banKhongCoQuyenTao") : tr("chonSpaceLuuTask");
  if (!d.title.trim()) return tr("nhapTenTask");
  if (req.assignee && !d.assigneeId) return tr("chonPICNguoiLam");
  const due = parseVnDateTimeInput(d.deadline);
  if (due === undefined) return tr("hanChuaDungDangNgay");
  if (req.deadline && !due) return tr("chonHan");
  if (quickCreateExtraBlocked(d.extra)) return tr("nhapLyDoBiChan");
  return null;
}

/** Draft → input của createCustomerTask / follow up của tương tác. */
export function customerTaskDraftToInput(d: CustomerTaskDraft, projectSpaceId?: string | null) {
  const due = parseVnDateTimeInput(d.deadline);
  return {
    typeId: d.typeId,
    title: d.title.trim(),
    description: quickCreateDescription(d.description),
    assigneeId: d.assigneeId || undefined,
    projectId: d.projectId || undefined,
    epicId: d.projectId ? d.epicId : undefined,
    targetSpaceId: d.projectId ? undefined : (d.pickedSpaceId || projectSpaceId || undefined),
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
}: {
  spaceId: string;
  customerId: string;
  /** Có → hiện ô "Khách hàng" chỉ đọc. */
  customerName?: string;
  /** Dự án đã gắn khách — chọn để task vào dự án đó. null = đang tải. */
  projects: readonly CustomerTaskProject[] | null;
  draft: CustomerTaskDraft;
  setDraft: Dispatch<SetStateAction<CustomerTaskDraft>>;
  disabled?: boolean;
  required?: TaskRequirements;
  autoFocusTitle?: boolean;
}) {
  const tr = useTranslations("components.sales.customer.customerTaskFields");
  const nameId = useId();
  const deadlineId = useId();
  const projectLabelId = useId();
  const epicLabelId = useId();
  const spaceLabelId = useId();
  const typeLabelId = useId();
  const assigneeLabelId = useId();

  const [spaces, setSpaces] = useState<Loadable<QuickCreateSpace[]>>({ status: "loading" });
  const [epics, setEpics] = useState<{ projectId: string; state: Loadable<CustomerProjectEpic[]> } | null>(null);
  const [options, setOptions] = useState<{ spaceId: string; state: Loadable<QuickCreateSpaceOptions> } | null>(null);
  const [showExtra, setShowExtra] = useState(false);
  const set = (patch: Partial<CustomerTaskDraft>) => setDraft((d) => ({ ...d, ...patch }));

  useEffect(() => {
    let alive = true;
    listQuickCreateSpaces()
      .then((list) => alive && setSpaces({ status: "ready", value: list }))
      .catch((err: unknown) => alive && setSpaces({ status: "error", message: actionErrorMessage(err, tr("khongTaiDuocDanhSach")) }));
    return () => {
      alive = false;
    };
  }, [tr]);

  const projectList = projects ?? [];
  const project = projectList.find((p) => p.id === draft.projectId) ?? null;
  const spaceList = useMemo(() => (spaces.status === "ready" ? spaces.value : []), [spaces]);
  // Có dự án → task vào space của dự án; không → người dùng chọn space.
  const targetSpaceId = project ? project.spaceId : draft.pickedSpaceId;
  const targetSpace = spaceList.find((s) => s.id === targetSpaceId) ?? null;
  const projectSpaceDenied = !!project && spaces.status === "ready" && !targetSpace;

  // Đổi space đích → chọn lại loại mặc định, nạp người làm của space đó.
  useEffect(() => {
    // Người phối hợp / duyệt / nhắc là thành viên của space cũ → bỏ chọn.
    setDraft((d) => ({
      ...d,
      typeId: initialQuickCreateTypeId(targetSpace),
      assigneeId: "",
      extra: { ...d.extra, collaboratorIds: [], reviewerId: "", remindUserIds: [] },
    }));
    if (!targetSpace) return;
    let alive = true;
    const id = targetSpace.id;
    setOptions({ spaceId: id, state: { status: "loading" } });
    listQuickCreateSpaceOptions(id)
      .then((value) => alive && setOptions({ spaceId: id, state: { status: "ready", value } }))
      .catch((err: unknown) => alive && setOptions({ spaceId: id, state: { status: "error", message: actionErrorMessage(err) } }));
    return () => {
      alive = false;
    };
  }, [targetSpace, setDraft]);

  // Chọn dự án → nạp nhóm việc (Epic) của dự án.
  const projectId = draft.projectId;
  useEffect(() => {
    setDraft((d) => ({ ...d, epicId: "" }));
    if (!projectId) return;
    let alive = true;
    setEpics({ projectId, state: { status: "loading" } });
    listCustomerProjectEpics(spaceId, customerId, projectId)
      .then((value) => {
        if (!alive) return;
        setEpics({ projectId, state: { status: "ready", value } });
        if (value.length === 1) setDraft((d) => ({ ...d, epicId: value[0].id }));
      })
      .catch((err: unknown) => alive && setEpics({ projectId, state: { status: "error", message: actionErrorMessage(err) } }));
    return () => {
      alive = false;
    };
  }, [projectId, spaceId, customerId, setDraft]);

  const epicState = epics?.projectId === projectId ? epics.state : null;
  const epicList = epicState?.status === "ready" ? epicState.value : [];
  const memberState = options?.spaceId === targetSpaceId ? options.state : null;
  // OGS-132: Task của staff (space CRM / người làm là người thật) → form gọn: ẩn "Giờ công dự kiến" và bỏ giá trị đã nhập.
  const typeKind = targetSpace?.types.find((t) => t.id === draft.typeId)?.kind;
  const compact = isCompactWorkItem(
    { typeName: typeKind === "task" ? "Task" : typeKind ?? null },
    { type: targetSpace?.type },
    compactAssignee(draft.assigneeId, memberState?.status === "ready" ? memberState.value.members : []),
  );
  const hasEstimate = !!draft.extra.estimate;
  useEffect(() => {
    if (compact && hasEstimate) setDraft((d) => ({ ...d, extra: { ...d.extra, estimate: "" } }));
  }, [compact, hasEstimate, setDraft]);
  const assigneeOptions = useMemo(
    () => [
      ...(required.assignee ? [] : [{ value: "", label: tr("chuaGiao"), leading: <EmptyOptionAvatar /> }]),
      ...personOptions(memberState?.status === "ready" ? memberState.value.members : []),
    ],
    [memberState, required.assignee, tr],
  );
  const deadlineInvalid = parseVnDateTimeInput(draft.deadline) === undefined;
  const star = <span className="text-red-600">*</span>;

  if (spaces.status === "loading")
    return (
      <p className="flex items-center gap-2 py-4 text-[13px] text-slate-500" role="status">
        <LoaderCircle size={14} className="animate-spin" aria-hidden /> {tr("dangTai")}
      </p>
    );
  if (spaces.status === "error")
    return (
      <p role="alert" className="py-4 text-[13px] text-red-700">
        {spaces.message}
      </p>
    );

  return (
    <div className="space-y-4">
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
            options={[
              { value: NO_PROJECT, label: tr("khongChonTaskFollowUp") },
              ...projectList.map((p) => ({ value: p.id, label: `${p.name} · ${p.spaceName}` })),
            ]}
            placeholder={projects === null ? tr("dangTai") : tr("khongChonTaskFollowUp")}
            aria-labelledby={projectLabelId}
            emptyText={tr("khongCoDuAnNao")}
            disabled={disabled || projects === null}
          />
        </div>
      </div>

      {project ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="min-w-0">
            <span className={TASK_LABEL}>{tr("space")}</span>
            <p className="flex h-10 items-center truncate rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700">{project.spaceName}</p>
          </div>
          <div className="min-w-0">
            <span id={epicLabelId} className={TASK_LABEL}>
              {tr("nhomViecEpic")} {star}
            </span>
            <CustomSelect
              value={draft.epicId}
              onChange={(v) => set({ epicId: v })}
              options={epicList.map((ep) => ({ value: ep.id, label: ep.code ? `${ep.code} ${ep.title}` : ep.title }))}
              placeholder={epicState?.status === "loading" ? tr("dangTai") : tr("chonNhomViec")}
              aria-labelledby={epicLabelId}
              alwaysSearchable
              emptyText={tr("khongCoNhomViecNao")}
              disabled={disabled || epicState?.status !== "ready" || epicList.length === 0}
            />
            {epicState?.status === "ready" && epicList.length === 0 && (
              <p className="mt-1 text-[12px] text-amber-700">{tr("duAnChuaCoNhom")}</p>
            )}
            {epicState?.status === "error" && <p className="mt-1 text-[12px] text-red-700">{epicState.message}</p>}
          </div>
        </div>
      ) : (
        <div className="min-w-0">
          <span id={spaceLabelId} className={TASK_LABEL}>
            {tr("space2")} {star}
          </span>
          <CustomSelect
            value={targetSpace ? draft.pickedSpaceId : ""}
            onChange={(v) => set({ pickedSpaceId: v })}
            options={spaceList.map((s) => ({ value: s.id, label: s.name }))}
            placeholder={tr("chonSpaceLuuTask")}
            aria-labelledby={spaceLabelId}
            emptyText={tr("khongCoSpaceNaoKhop")}
            disabled={disabled}
          />
        </div>
      )}
      {projectSpaceDenied && (
        <p role="alert" className="-mt-2 text-[12px] text-red-700">
          {tr("banKhongCoQuyenTao2")}
        </p>
      )}

      <div>
        <span id={typeLabelId} className={TASK_LABEL}>
          {tr("loai")} {star}
        </span>
        <div role="radiogroup" aria-labelledby={typeLabelId} className="flex h-10 gap-2 sm:max-w-sm">
          {(targetSpace?.types ?? []).map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={draft.typeId === t.id}
              onClick={() => set({ typeId: t.id })}
              disabled={disabled}
              className={cn(
                "flex-1 rounded-lg border px-3 text-[13px] font-semibold transition-colors disabled:opacity-60",
                FOCUS_RING,
                draft.typeId === t.id ? "border-blue-500 bg-blue-50 text-blue-700" : "border-slate-200 text-slate-600 hover:border-slate-300",
              )}
            >
              {t.label}
            </button>
          ))}
          {!targetSpace && <p className="self-center text-[13px] text-slate-500">{project ? "—" : tr("chonSpaceTruoc")}</p>}
        </div>
      </div>

      <div>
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
          className={TASK_INPUT}
          autoComplete="off"
          disabled={disabled}
        />
      </div>

      <div>
        <span className={TASK_LABEL}>{tr("moTa")}</span>
        <RichTextEditor value={draft.description} onChange={(v) => set({ description: v })} placeholder={tr("moTaTask")} upload={null} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <span id={assigneeLabelId} className={TASK_LABEL}>
            {required.assignee ? <>{tr("pICNguoiLam")} {star}</> : tr("nguoiLam")}
          </span>
          <CustomSelect
            value={draft.assigneeId}
            onChange={(v) => set({ assigneeId: v })}
            options={assigneeOptions}
            placeholder={!targetSpace ? tr("chonSpaceTruoc") : memberState?.status === "loading" ? tr("dangTai") : required.assignee ? tr("chonPIC") : tr("chuaGiao")}
            aria-labelledby={assigneeLabelId}
            alwaysSearchable
            emptyText={tr("khongCoAiKhop")}
            disabled={!targetSpace || disabled || memberState?.status !== "ready"}
          />
        </div>
        <div className="min-w-0">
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
            aria-invalid={deadlineInvalid}
            className={cn(TASK_INPUT, deadlineInvalid && "border-red-400")}
          />
          {deadlineInvalid && <p className="mt-1 text-[12px] text-red-700">{tr("hanChuaDungDangNgay")}</p>}
        </div>
      </div>

      <div className="rounded-lg border border-slate-200">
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
              members={memberState?.status === "ready" ? memberState.value.members : []}
              disabled={disabled || !targetSpace}
              hideDeadline
              hideEstimate={compact}
            />
          </div>
        )}
      </div>
    </div>
  );
}
