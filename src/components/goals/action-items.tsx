"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CustomSelect } from "@/components/custom-select";
import { EmptyOptionAvatar, personOption } from "@/components/ui/person-option";
import { createActionItem, setActionItemStatus } from "@/actions/goal-meetings";
import type { MeetingUser } from "@/components/goals/meeting-dialog";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { actionErrorMessage } from "@/lib/action-error";

type ActionStatus = "OPEN" | "IN_PROGRESS" | "DONE" | "CANCELLED";

interface ActionItem {
  id: string;
  title: string;
  description: string | null;
  status: ActionStatus;
  dueDate: Date | string | null;
  completedAt: Date | string | null;
  meetingId: string | null;
  assignee: { id: string; name: string } | null;
}

interface MeetingOption {
  id: string;
  title: string;
}

interface ActionItemsProps {
  goalId: string;
  items: ActionItem[];
  users: MeetingUser[];
  meetings: MeetingOption[];
  /** Admin / PIC goal: thêm action, đổi trạng thái. Người khác chỉ xem. */
  canManage?: boolean;
}

const STATUS_OPTIONS = [
  { value: "OPEN", label: "Mở" },
  { value: "IN_PROGRESS", label: "Đang làm" },
  { value: "DONE", label: "Xong" },
  { value: "CANCELLED", label: "Hủy" },
];

const STATUS_DOT: Record<ActionStatus, string> = {
  OPEN: "bg-slate-400",
  IN_PROGRESS: "bg-blue-500",
  DONE: "bg-green-500",
  CANCELLED: "bg-slate-300",
};

function fmtDate(d: Date | string | null): string {
  if (!d) return "—";
  const date = new Date(d);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

function isOverdue(due: Date | string | null, status: ActionStatus): boolean {
  if (!due || status === "DONE" || status === "CANCELLED") return false;
  return new Date(due).getTime() < Date.now();
}

/** Action plan của goal — list + tạo + đổi trạng thái, highlight quá hạn. */
export function ActionItems({ goalId, items, users, meetings, canManage = true }: ActionItemsProps) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [meetingId, setMeetingId] = useState("");
  const [adding, setAdding] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const assigneeOptions = [
    { value: "", label: "Chưa giao", leading: <EmptyOptionAvatar /> },
    ...users.map((u) => personOption(u)),
  ];
  const meetingOptions = [
    { value: "", label: "Không gắn meeting" },
    ...meetings.map((m) => ({ value: m.id, label: m.title })),
  ];

  async function handleAdd(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      toast.error("Cần nhập tên action");
      return;
    }
    setAdding(true);
    try {
      await createActionItem({
        goalId,
        title: trimmed,
        assigneeId: assigneeId || undefined,
        dueDate: dueDate ? new Date(dueDate) : undefined,
        meetingId: meetingId || undefined,
      });
      setTitle("");
      setAssigneeId("");
      setDueDate("");
      setMeetingId("");
      toast.success("Đã thêm action");
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không thể thêm action"));
    } finally {
      setAdding(false);
    }
  }

  async function handleStatus(id: string, status: string) {
    setPendingId(id);
    try {
      await setActionItemStatus({ id, status: status as ActionStatus });
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không thể cập nhật"));
    } finally {
      setPendingId(null);
    }
  }

  const order: Record<ActionStatus, number> = { OPEN: 0, IN_PROGRESS: 1, DONE: 2, CANCELLED: 3 };
  const sorted = [...items].sort((a, b) => order[a.status] - order[b.status]);

  return (
    <div className="rounded-xl border border-slate-200/60 bg-white">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <h3 className="text-[13px] font-semibold text-slate-800">Action plan ({items.length})</h3>
      </div>

      <div className="px-4 py-3">
        {sorted.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-slate-500">
            Chưa có action plan — tạo từ meeting review hoặc thêm bên dưới
          </p>
        ) : (
          <ul className="space-y-1.5">
            {sorted.map((item) => {
              const overdue = isOverdue(item.dueDate, item.status);
              return (
                <li
                  key={item.id}
                  className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 ${
                    overdue ? "border-red-200 bg-red-50/40" : "border-slate-100"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[item.status]}`}
                    />
                    <div className="min-w-0">
                      <p
                        className={`truncate text-[13px] ${
                          item.status === "DONE" || item.status === "CANCELLED"
                            ? "text-slate-400 line-through"
                            : "text-slate-700"
                        }`}
                      >
                        {item.title}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {item.assignee ? (
                          <UserCardTrigger userId={item.assignee.id} name={item.assignee.name} className="inline rounded">
                            <span className="hover:underline">{item.assignee.name}</span>
                          </UserCardTrigger>
                        ) : (
                          "Chưa giao"
                        )}
                        {item.dueDate && (
                          <span className={overdue ? "ml-1 font-medium text-red-500" : "ml-1"}>
                            · hạn {fmtDate(item.dueDate)}
                            {overdue ? " (quá hạn)" : ""}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="w-32 shrink-0">
                    {canManage ? (
                      <CustomSelect
                        value={item.status}
                        onChange={(v) => handleStatus(item.id, v)}
                        options={STATUS_OPTIONS}
                        disabled={pendingId === item.id}
                      />
                    ) : (
                      <span className="text-[12px] font-medium text-slate-600">
                        {STATUS_OPTIONS.find((o) => o.value === item.status)?.label ?? item.status}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {canManage && (
      <form onSubmit={handleAdd} className="space-y-2.5 border-t border-slate-100 px-4 py-3">
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Tên action mới..."
          className="h-9 border-slate-200 bg-slate-50/50 text-sm focus:border-blue-500 focus:bg-white"
        />
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <CustomSelect
            value={assigneeId}
            onChange={setAssigneeId}
            options={assigneeOptions}
            placeholder="Người phụ trách"
          />
          <Input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="h-10 border-slate-200 bg-slate-50/50 text-sm focus:border-blue-500 focus:bg-white"
          />
          <CustomSelect
            value={meetingId}
            onChange={setMeetingId}
            options={meetingOptions}
            placeholder="Gắn meeting"
          />
        </div>
        <div className="flex justify-end">
          <Button
            type="submit"
            size="sm"
            disabled={adding || title.trim() === ""}
            className="h-9 bg-blue-600 px-3 text-[13px] font-medium text-white hover:bg-blue-700"
          >
            {adding ? "Đang thêm..." : "Thêm action"}
          </Button>
        </div>
      </form>
      )}
    </div>
  );
}
