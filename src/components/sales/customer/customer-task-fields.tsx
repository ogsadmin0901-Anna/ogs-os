"use client";

// Các ô của form "Tạo task" gắn khách (OGS-61) — dùng chung cho hộp thoại Tạo task ở tab "Dự án & Việc" và task follow up của tương tác
// (OGS-65, bắt buộc PIC + Hạn). Khách (chỉ đọc) · Dự án đã gắn khách (tuỳ chọn) → Nhóm việc (Epic) · hoặc Space (mặc định space CRM của
// khách khi được tạo ở đó) · Loại (User Story / Task) · Tên · Mô tả · Người làm · Hạn ngày giờ GMT+7.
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
}

export function emptyCustomerTaskDraft(defaultSpaceId = "", title = ""): CustomerTaskDraft {
  return { projectId: NO_PROJECT, epicId: "", pickedSpaceId: defaultSpaceId, typeId: "", title, description: "", assigneeId: "", deadline: "" };
}

/** Bắt buộc PIC + Hạn (task follow up của tương tác). */
export interface TaskRequirements {
  assignee?: boolean;
  deadline?: boolean;
}

/** Lý do chưa lưu được (null = đủ). typeId rỗng = chưa có space đích hợp lệ (space không có quyền tạo → không có loại). */
export function customerTaskDraftProblem(d: CustomerTaskDraft, req: TaskRequirements = {}): string | null {
  if (d.projectId && !d.epicId) return "Chọn nhóm việc (Epic) của dự án";
  // Loại tự chọn khi space đích hợp lệ → chưa có loại = chưa chọn space (hoặc không có quyền tạo ở space của dự án).
  if (!d.typeId) return d.projectId ? "Bạn không có quyền tạo việc ở space của dự án này" : "Chọn space lưu task";
  if (!d.title.trim()) return "Nhập tên task";
  if (req.assignee && !d.assigneeId) return "Chọn PIC (người làm)";
  const due = parseVnDateTimeInput(d.deadline);
  if (due === undefined) return "Hạn chưa đúng dạng ngày giờ";
  if (req.deadline && !due) return "Chọn hạn";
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
  const set = (patch: Partial<CustomerTaskDraft>) => setDraft((d) => ({ ...d, ...patch }));

  useEffect(() => {
    let alive = true;
    listQuickCreateSpaces()
      .then((list) => alive && setSpaces({ status: "ready", value: list }))
      .catch((err: unknown) => alive && setSpaces({ status: "error", message: actionErrorMessage(err, "Không tải được danh sách space — đóng hộp và thử lại") }));
    return () => {
      alive = false;
    };
  }, []);

  const projectList = projects ?? [];
  const project = projectList.find((p) => p.id === draft.projectId) ?? null;
  const spaceList = useMemo(() => (spaces.status === "ready" ? spaces.value : []), [spaces]);
  // Có dự án → task vào space của dự án; không → người dùng chọn space.
  const targetSpaceId = project ? project.spaceId : draft.pickedSpaceId;
  const targetSpace = spaceList.find((s) => s.id === targetSpaceId) ?? null;
  const projectSpaceDenied = !!project && spaces.status === "ready" && !targetSpace;

  // Đổi space đích → chọn lại loại mặc định, nạp người làm của space đó.
  useEffect(() => {
    setDraft((d) => ({ ...d, typeId: initialQuickCreateTypeId(targetSpace), assigneeId: "" }));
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
  const assigneeOptions = useMemo(
    () => [
      ...(required.assignee ? [] : [{ value: "", label: "Chưa giao", leading: <EmptyOptionAvatar /> }]),
      ...personOptions(memberState?.status === "ready" ? memberState.value.members : []),
    ],
    [memberState, required.assignee],
  );
  const deadlineInvalid = parseVnDateTimeInput(draft.deadline) === undefined;
  const star = <span className="text-red-600">*</span>;

  if (spaces.status === "loading")
    return (
      <p className="flex items-center gap-2 py-4 text-[13px] text-slate-500" role="status">
        <LoaderCircle size={14} className="animate-spin" aria-hidden /> Đang tải…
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
            <span className={TASK_LABEL}>Khách hàng</span>
            <p className="flex h-10 items-center truncate rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700">{customerName}</p>
          </div>
        )}
        <div className="min-w-0">
          <span id={projectLabelId} className={TASK_LABEL}>
            Dự án
          </span>
          <CustomSelect
            value={draft.projectId}
            onChange={(v) => set({ projectId: v })}
            options={[
              { value: NO_PROJECT, label: "Không chọn (task follow up)" },
              ...projectList.map((p) => ({ value: p.id, label: `${p.name} · ${p.spaceName}` })),
            ]}
            placeholder={projects === null ? "Đang tải…" : "Không chọn (task follow up)"}
            aria-labelledby={projectLabelId}
            emptyText="Không có dự án nào khớp"
            disabled={disabled || projects === null}
          />
        </div>
      </div>

      {project ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="min-w-0">
            <span className={TASK_LABEL}>Space</span>
            <p className="flex h-10 items-center truncate rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700">{project.spaceName}</p>
          </div>
          <div className="min-w-0">
            <span id={epicLabelId} className={TASK_LABEL}>
              Nhóm việc (Epic) {star}
            </span>
            <CustomSelect
              value={draft.epicId}
              onChange={(v) => set({ epicId: v })}
              options={epicList.map((ep) => ({ value: ep.id, label: ep.code ? `${ep.code} ${ep.title}` : ep.title }))}
              placeholder={epicState?.status === "loading" ? "Đang tải…" : "Chọn nhóm việc"}
              aria-labelledby={epicLabelId}
              alwaysSearchable
              emptyText="Không có nhóm việc nào khớp"
              disabled={disabled || epicState?.status !== "ready" || epicList.length === 0}
            />
            {epicState?.status === "ready" && epicList.length === 0 && (
              <p className="mt-1 text-[12px] text-amber-700">Dự án chưa có nhóm việc (Epic) — thêm ở trang dự án, hoặc bỏ chọn dự án.</p>
            )}
            {epicState?.status === "error" && <p className="mt-1 text-[12px] text-red-700">{epicState.message}</p>}
          </div>
        </div>
      ) : (
        <div className="min-w-0">
          <span id={spaceLabelId} className={TASK_LABEL}>
            Space {star}
          </span>
          <CustomSelect
            value={targetSpace ? draft.pickedSpaceId : ""}
            onChange={(v) => set({ pickedSpaceId: v })}
            options={spaceList.map((s) => ({ value: s.id, label: `${s.name} (${s.key})` }))}
            placeholder="Chọn space lưu task"
            aria-labelledby={spaceLabelId}
            emptyText="Không có space nào khớp"
            disabled={disabled}
          />
        </div>
      )}
      {projectSpaceDenied && (
        <p role="alert" className="-mt-2 text-[12px] text-red-700">
          Bạn không có quyền tạo việc ở space của dự án này.
        </p>
      )}

      <div>
        <span id={typeLabelId} className={TASK_LABEL}>
          Loại {star}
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
          {!targetSpace && <p className="self-center text-[13px] text-slate-500">{project ? "—" : "Chọn space trước"}</p>}
        </div>
      </div>

      <div>
        <label htmlFor={nameId} className={TASK_LABEL}>
          Tên {star}
        </label>
        <input
          id={nameId}
          value={draft.title}
          onChange={(e) => set({ title: e.target.value })}
          maxLength={WORK_ITEM_TITLE_MAX}
          required
          autoFocus={autoFocusTitle}
          placeholder="Tên task cần làm"
          className={TASK_INPUT}
          autoComplete="off"
          disabled={disabled}
        />
      </div>

      <div>
        <span className={TASK_LABEL}>Mô tả</span>
        <RichTextEditor value={draft.description} onChange={(v) => set({ description: v })} placeholder="Mô tả task…" upload={null} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <span id={assigneeLabelId} className={TASK_LABEL}>
            {required.assignee ? <>PIC (người làm) {star}</> : "Người làm"}
          </span>
          <CustomSelect
            value={draft.assigneeId}
            onChange={(v) => set({ assigneeId: v })}
            options={assigneeOptions}
            placeholder={!targetSpace ? "Chọn space trước" : memberState?.status === "loading" ? "Đang tải…" : required.assignee ? "Chọn PIC" : "Chưa giao"}
            aria-labelledby={assigneeLabelId}
            alwaysSearchable
            emptyText="Không có ai khớp"
            disabled={!targetSpace || disabled || memberState?.status !== "ready"}
          />
        </div>
        <div className="min-w-0">
          <label htmlFor={deadlineId} className={TASK_LABEL}>
            Hạn (ngày giờ) {required.deadline && star} <span className="font-normal text-slate-500">GMT+7</span>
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
          {deadlineInvalid && <p className="mt-1 text-[12px] text-red-700">Hạn chưa đúng dạng ngày giờ</p>}
        </div>
      </div>
    </div>
  );
}
