"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { EmptyOptionAvatar, personOptions } from "@/components/ui/person-option";
import { FOCUS, PersonAvatar } from "@/components/projects/project-ui";
import { AssigneeWithManager } from "@/components/spaces/assignee-with-manager";
import { useAssigneePairTitle } from "@/components/spaces/assignee-with-manager";
import type { ProjectPerson } from "@/lib/projects/types";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Người làm của 1 việc ngay trên dòng việc (avatar + tên). Bấm → chọn người ("Chưa giao" đầu danh sách). Đổi ngay trên dòng (lạc
// quan), lưu lỗi → trả lại người cũ. Không có quyền sửa → chỉ hiện chữ.

const UNASSIGNED = "";
const UNASSIGNED_LABEL = (t: Translate) => (t("chuaGiao"));

interface TaskAssigneePickerProps {
  taskTitle: string;
  assignee: ProjectPerson | null;
  /** Người phụ trách — avatar nhỏ chồng góc avatar PIC khi PIC là bot / khác người. */
  manager?: ProjectPerson | null;
  /** Người giao được (thành viên space). */
  people: readonly ProjectPerson[];
  canEdit: boolean;
  /** Lưu; trả true khi lưu được. */
  onSave: (person: ProjectPerson | null) => Promise<boolean>;
  className?: string;
}

/**
 * "Chưa giao" + người giao được, bot AI (`isAgent`) ở nhóm "Agent" phía dưới. Người đang làm mà không còn trong danh sách (rời
 * space, tài khoản hệ thống) vẫn hiện trên nút, nhưng không có trong menu để chọn lại.
 */
function assigneeOptions(t: Translate, people: readonly ProjectPerson[]): CustomSelectOption[] {
  return [{ value: UNASSIGNED, label: UNASSIGNED_LABEL(t), leading: <EmptyOptionAvatar /> }, ...personOptions(people)];
}

/** Cỡ PersonAvatar "sm" (px). */
const AVATAR_SM = 20;

function AssigneeFace({ person, manager }: { person: ProjectPerson | null; manager: ProjectPerson | null }) {
  const t = useTranslations("components.projects.tasks.taskAssigneePicker");
  return (
    <>
      {person ? (
        // Dòng hẹp (tên PIC đã chiếm chỗ) → chỉ cặp avatar; tên người phụ trách ở tooltip.
        <AssigneeWithManager assignee={person} manager={manager} assigneeIsBot={person.isAgent} size={AVATAR_SM} showName={false}>
          <PersonAvatar person={person} size="sm" />
        </AssigneeWithManager>
      ) : (
        <EmptyOptionAvatar />
      )}
      <span className={cn("min-w-0 truncate text-[13px]", person ? "text-slate-700" : "text-slate-500")}>{person?.name ?? UNASSIGNED_LABEL(t)}</span>
    </>
  );
}

export function TaskAssigneePicker({ taskTitle, assignee, manager = null, people, canEdit, onSave, className }: TaskAssigneePickerProps) {
  const t = useTranslations("components.projects.tasks.taskAssigneePicker");
  const pairTitleOf = useAssigneePairTitle();
  const [current, setCurrent] = useState<ProjectPerson | null>(assignee);
  const [busy, setBusy] = useState(false);
  // Dữ liệu mới từ server (tải lại trang dự án / nạp lại việc ở danh sách Projects) → hiện đúng người đã lưu, không giữ người chọn
  // lạc quan nếu server không đổi (EXC-1558).
  const [shown, setShown] = useState(assignee);
  if (shown !== assignee) {
    setShown(assignee);
    setCurrent(assignee);
  }
  const name = current?.name ?? UNASSIGNED_LABEL(t);
  const pairTitle = pairTitleOf({ assignee: current, manager, assigneeIsBot: current?.isAgent });

  if (!canEdit) {
    return (
      <span data-task-assignee title={pairTitle ?? name} className={cn("flex min-w-0 items-center gap-1.5", className)}>
        <AssigneeFace person={current} manager={manager} />
      </span>
    );
  }

  const change = async (value: string) => {
    if (value === (current?.id ?? UNASSIGNED)) return;
    const next = value === UNASSIGNED ? null : (people.find((p) => p.id === value) ?? null);
    setCurrent(next);
    setBusy(true);
    const ok = await onSave(next);
    setBusy(false);
    if (!ok) setCurrent(assignee);
  };

  return (
    <span data-task-assignee title={current ? (pairTitle && pairTitle !== name ? pairTitle : t("nguoiLam", { name })) : t("chuaGiaoBamDeGiao")} className={cn("flex min-w-0", className)}>
      <CustomSelect
        value={current?.id ?? UNASSIGNED}
        onChange={(v) => void change(v)}
        disabled={busy}
        aria-label={t("giaoViecDang", { taskTitle, name })}
        menuMinWidth={220}
        options={assigneeOptions(t, people)}
        triggerClassName={cn(
          "group/assignee -mx-1 inline-flex h-7 min-w-0 max-w-full items-center gap-1.5 rounded-md px-1 transition-colors hover:bg-slate-100 aria-expanded:bg-slate-100 disabled:opacity-60",
          FOCUS,
        )}
        triggerContent={
          <>
            <AssigneeFace person={current} manager={manager} />
            <ChevronDown
              size={12}
              aria-hidden
              className="shrink-0 text-slate-400 opacity-0 transition-opacity group-hover/assignee:opacity-100 group-focus-visible/assignee:opacity-100 group-aria-expanded/assignee:opacity-100 [@media(hover:none)]:opacity-100"
            />
          </>
        }
      />
    </span>
  );
}
