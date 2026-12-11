"use client";

import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { WORK_ITEM_STATUS_BADGE } from "@/lib/constants";
import { isWorkStatus } from "@/lib/work-item-status";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { withAgentGroup } from "@/lib/people-options";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Ô chọn PIC / Status trong bảng Subtasks của panel work item: trigger giữ nguyên avatar tròn / badge
// (hàng bảng không cao thêm), menu là CustomSelect chung của app (portal, tự lật, tìm không dấu, bàn phím).

interface Person {
  id: string;
  name: string;
  avatarUrl?: string | null;
  /** Bot AI → menu PIC xếp vào nhóm "Agent" dưới người thật. */
  isAgent?: boolean;
}

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:ring-offset-1";
/** Menu rộng hơn ô bảng (avatar 24px / badge) để đọc được tên đầy đủ. */
const PIC_MENU_MIN_WIDTH = 220;
const STATUS_MENU_MIN_WIDTH = 160;

const SUBTASK_STATUSES = (tWorkStatus: Translate) => ([
  { value: "TODO", label: tWorkStatus("TODO"), dot: "bg-slate-400" },
  { value: "IN_PROGRESS", label: tWorkStatus("IN_PROGRESS"), dot: "bg-blue-500" },
  { value: "DONE", label: tWorkStatus("DONE"), dot: "bg-green-500" },
] as const);

function PersonAvatar({ name, avatarUrl, size }: { name: string; avatarUrl?: string | null; size: "sm" | "md" }) {
  const box = size === "md" ? "h-6 w-6 text-[8px]" : "h-5 w-5 text-[7px]";
  return (
    <UserAvatar name={name} avatarUrl={avatarUrl} className={`flex shrink-0 items-center justify-center rounded-full bg-blue-500 font-bold text-white ${box}`} />
  );
}

function EmptyAvatar({ size }: { size: "sm" | "md" }) {
  const box = size === "md" ? "h-6 w-6" : "h-5 w-5";
  return (
    <span aria-hidden className={`flex shrink-0 items-center justify-center rounded-full border border-dashed border-slate-300 text-slate-400 ${box}`}>
      <svg width="8" height="8" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
    </span>
  );
}

interface SubtaskAssigneeSelectProps {
  assignee: Person | null;
  members: Person[];
  /** Nhận id người mới, "" = bỏ giao. Chỉ gọi khi giá trị thực sự đổi (như select gốc của trình duyệt). */
  onChange: (assigneeId: string) => void;
  disabled?: boolean;
}

export function SubtaskAssigneeSelect({ assignee, members, onChange, disabled }: SubtaskAssigneeSelectProps) {
  const t = useTranslations("components.spaces.subtaskCellSelects");
  // Không sửa được → không có gì để chọn: avatar PIC thành nút mở hồ sơ (giữ nguyên hình tròn trong ô bảng).
  if (disabled && assignee) {
    return (
      <UserCardTrigger userId={assignee.id} name={assignee.name} className="flex transition-shadow hover:ring-2 hover:ring-blue-300">
        <span title={assignee.name}>
          <PersonAvatar name={assignee.name} avatarUrl={assignee.avatarUrl} size="md" />
        </span>
      </UserCardTrigger>
    );
  }
  const value = assignee?.id ?? "";
  const unassignedLabel = t("chuaGiao");
  // PIC hiện tại không còn trong danh sách thành viên (vd đã rời space) → vẫn hiện + đánh dấu trong menu.
  const people = assignee && !members.some((m) => m.id === assignee.id) ? [assignee, ...members] : members;
  const options: CustomSelectOption[] = [
    { value: "", label: unassignedLabel, leading: <EmptyAvatar size="sm" /> },
    ...withAgentGroup(people, (m) => ({ value: m.id, label: m.name, leading: <PersonAvatar name={m.name} avatarUrl={m.avatarUrl} size="sm" /> })),
  ];
  return (
    <CustomSelect
      value={value}
      onChange={(next) => { if (next !== value) onChange(next); }}
      options={options}
      disabled={disabled}
      aria-label={`PIC: ${assignee?.name ?? unassignedLabel}`}
      menuMinWidth={PIC_MENU_MIN_WIDTH}
      triggerClassName={`flex rounded-full transition-shadow hover:ring-2 hover:ring-blue-300 ${FOCUS_RING}`}
      triggerContent={
        <span title={assignee?.name ?? unassignedLabel}>
          {assignee ? <PersonAvatar name={assignee.name} avatarUrl={assignee.avatarUrl} size="md" /> : <EmptyAvatar size="md" />}
        </span>
      }
    />
  );
}

interface SubtaskStatusSelectProps {
  status: string;
  /** Chỉ gọi khi trạng thái thực sự đổi. */
  onChange: (status: string) => void;
  disabled?: boolean;
}

export function SubtaskStatusSelect({ status, onChange, disabled }: SubtaskStatusSelectProps) {
  const t = useTranslations("components.spaces.subtaskCellSelects");
  const tWorkStatus = useTranslations("common.workStatus");
  const label = isWorkStatus(status) ? tWorkStatus(status) : status.replace(/_/g, " ");
  const options: CustomSelectOption[] = SUBTASK_STATUSES(tWorkStatus).map((s) => ({
    value: s.value,
    label: s.label,
    leading: <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${s.dot}`} />,
  }));
  return (
    <CustomSelect
      value={status}
      onChange={(next) => { if (next !== status) onChange(next); }}
      options={options}
      disabled={disabled}
      aria-label={t("status", { label })}
      menuMinWidth={STATUS_MENU_MIN_WIDTH}
      triggerClassName={`inline-flex items-center gap-0.5 whitespace-nowrap rounded-full border px-1.5 py-0.5 text-[10px] font-semibold hover:opacity-80 ${WORK_ITEM_STATUS_BADGE[status] ?? ""} ${FOCUS_RING}`}
      triggerContent={
        <>
          {label}
          <svg width="8" height="8" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden><path d="M4 6l4 4 4-4" /></svg>
        </>
      }
    />
  );
}
