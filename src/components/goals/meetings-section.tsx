"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { MeetingDialog, type MeetingUser } from "@/components/goals/meeting-dialog";
import { setMeetingStatus, setActionItemStatus } from "@/actions/goal-meetings";
import { actionErrorMessage } from "@/lib/action-error";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";

type MeetingStatus = "SCHEDULED" | "COMPLETED" | "CANCELLED";
type ActionStatus = "OPEN" | "IN_PROGRESS" | "DONE" | "CANCELLED";

interface MeetingActionItem {
  id: string;
  title: string;
  status: ActionStatus;
  dueDate: Date | string | null;
  assignee: { id: string; name: string } | null;
}

interface Meeting {
  id: string;
  title: string;
  scheduledAt: Date | string;
  status: MeetingStatus;
  slippageReason: string | null;
  blockers: string | null;
  notes: string | null;
  conclusion: string | null;
  meetingUrl: string | null;
  createdBy: { id: string; name: string } | null;
  attendees: { user: { id: string; name: string } }[];
  actionItems: MeetingActionItem[];
}

interface MeetingsSectionProps {
  goalId: string;
  goalTitle: string;
  meetings: Meeting[];
  users: MeetingUser[];
  /** Admin / PIC goal: tạo meeting, chốt / huỷ, đánh dấu action xong. Người khác chỉ xem. */
  canManage?: boolean;
}

const MEETING_STATUS_BADGE: Record<MeetingStatus, string> = {
  SCHEDULED: "bg-blue-50 text-blue-700 ring-1 ring-blue-200",
  COMPLETED: "bg-green-50 text-green-700 ring-1 ring-green-200",
  CANCELLED: "bg-slate-100 text-slate-400 ring-1 ring-slate-200 line-through",
};

const MEETING_STATUS_LABEL: Record<MeetingStatus, string> = {
  SCHEDULED: "Đã lên lịch",
  COMPLETED: "Hoàn thành",
  CANCELLED: "Đã hủy",
};

const ACTION_STATUS_BADGE: Record<ActionStatus, string> = {
  OPEN: "bg-slate-100 text-slate-600",
  IN_PROGRESS: "bg-blue-50 text-blue-700",
  DONE: "bg-green-50 text-green-700",
  CANCELLED: "bg-slate-100 text-slate-400 line-through",
};

const ACTION_STATUS_LABEL: Record<ActionStatus, string> = {
  OPEN: "Mở",
  IN_PROGRESS: "Đang làm",
  DONE: "Xong",
  CANCELLED: "Hủy",
};

function fmtDateTime(d: Date | string): string {
  const date = new Date(d);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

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

/** Section meetings: list + status actions + nested action items + nút tạo meeting. */
export function MeetingsSection({ goalId, goalTitle, meetings, users, canManage = true }: MeetingsSectionProps) {
  const router = useRouter();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [completing, setCompleting] = useState<Meeting | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  // Gập/mở từng meeting — mặc định chỉ mở meeting mới nhất để đỡ tường chữ.
  const [expanded, setExpanded] = useState<Set<string>>(() => {
    const latest = [...meetings].sort(
      (a, b) => new Date(b.scheduledAt).getTime() - new Date(a.scheduledAt).getTime(),
    )[0];
    return new Set(latest ? [latest.id] : []);
  });
  const toggleExpand = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  async function handleCancel(meeting: Meeting) {
    setPendingId(meeting.id);
    try {
      await setMeetingStatus({ meetingId: meeting.id, status: "CANCELLED" });
      toast.success("Đã hủy meeting");
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không thể hủy"));
    } finally {
      setPendingId(null);
    }
  }

  async function handleActionStatus(id: string, status: ActionStatus) {
    setPendingId(id);
    try {
      await setActionItemStatus({ id, status });
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không thể cập nhật"));
    } finally {
      setPendingId(null);
    }
  }

  const sorted = [...meetings].sort(
    (a, b) => new Date(b.scheduledAt).getTime() - new Date(a.scheduledAt).getTime(),
  );

  return (
    <div className="rounded-xl border border-slate-200/60 bg-white">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <h3 className="text-[13px] font-semibold text-slate-800">
          Meeting review ({meetings.length})
        </h3>
        {canManage && (
          <Button
            type="button"
            onClick={() => setDialogOpen(true)}
            className="h-8 bg-blue-600 px-3 text-[12px] font-medium text-white hover:bg-blue-700"
          >
            Tạo meeting
          </Button>
        )}
      </div>

      {sorted.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-10 text-center">
          <svg
            width="44"
            height="44"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.2"
            className="text-slate-300"
          >
            <rect x="3" y="4" width="18" height="17" rx="2" />
            <path d="M16 2v4M8 2v4M3 10h18" strokeLinecap="round" />
          </svg>
          <p className="mt-3 text-[13px] text-slate-500">Chưa có meeting nào</p>
          <p className="mt-1 text-[12px] text-slate-400">
            Tạo meeting review khi goal có rủi ro hoặc cần điều chỉnh
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-slate-100">
          {sorted.map((meeting) => {
            const isOpen = expanded.has(meeting.id);
            const doneActions = meeting.actionItems.filter((a) => a.status === "DONE").length;
            const hasContext = meeting.slippageReason || meeting.blockers || meeting.notes;
            return (
              <li key={meeting.id} className="px-4 py-3">
                {/* Header — bấm vào tiêu đề để mở/đóng; nút action tách riêng, không toggle */}
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => toggleExpand(meeting.id)}
                    aria-expanded={isOpen}
                    className="group flex min-w-0 flex-1 items-start gap-2 text-left"
                  >
                    <svg
                      width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"
                      className={`mt-[3px] shrink-0 text-slate-400 transition-transform ${isOpen ? "rotate-90" : ""}`}
                    >
                      <path d="M9 6l6 6-6 6" />
                    </svg>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-semibold text-slate-800 group-hover:text-blue-700">{meeting.title}</span>
                        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${MEETING_STATUS_BADGE[meeting.status]}`}>
                          {MEETING_STATUS_LABEL[meeting.status]}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[12px] text-slate-500">
                        {fmtDateTime(meeting.scheduledAt)}
                        {meeting.attendees.length > 0 ? ` · ${meeting.attendees.length} người` : ""}
                        {meeting.actionItems.length > 0 ? ` · ${doneActions}/${meeting.actionItems.length} action` : ""}
                      </p>
                    </div>
                  </button>
                  {canManage && meeting.status === "SCHEDULED" && (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setCompleting(meeting)}
                        disabled={pendingId === meeting.id}
                        className="rounded-md px-2 py-1 text-[12px] font-medium text-green-600 transition-colors hover:bg-green-50 disabled:opacity-50"
                      >
                        Hoàn thành
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCancel(meeting)}
                        disabled={pendingId === meeting.id}
                        className="rounded-md px-2 py-1 text-[12px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
                      >
                        Hủy
                      </button>
                    </div>
                  )}
                </div>

                {isOpen && (
                  <div className="mt-3 space-y-2.5 pl-[21px]">
                    {meeting.attendees.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-slate-500">
                          Tạo bởi{" "}
                          {meeting.createdBy ? (
                            <UserCardTrigger userId={meeting.createdBy.id} name={meeting.createdBy.name} className="inline rounded">
                              <span className="hover:underline">{meeting.createdBy.name}</span>
                            </UserCardTrigger>
                          ) : (
                            "—"
                          )}{" "}
                          · Người dự:
                        </span>
                        {meeting.attendees.map((a) => (
                          <UserCardTrigger key={a.user.id} userId={a.user.id} name={a.user.name}>
                            <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600 hover:underline">
                              {a.user.name}
                            </span>
                          </UserCardTrigger>
                        ))}
                      </div>
                    )}

                    {meeting.meetingUrl && /^https?:\/\//i.test(meeting.meetingUrl) && (
                      <a href={meeting.meetingUrl} target="_blank" rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-md bg-green-50 px-2.5 py-1 text-[12px] font-medium text-green-700 transition-colors hover:bg-green-100">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M15 10l4.5-2.5v9L15 14M3 7a2 2 0 012-2h8a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" /></svg>
                        Tham gia Meet
                      </a>
                    )}

                    {/* Bối cảnh: mỗi mục 1 nhãn riêng (không nhồi 1 dòng) → dễ đọc */}
                    {hasContext && (
                      <div className="space-y-2 rounded-lg bg-slate-50 px-3 py-2.5">
                        {meeting.slippageReason && <NoteBlock label="Lý do chậm" text={meeting.slippageReason} />}
                        {meeting.blockers && <NoteBlock label="Khó khăn" text={meeting.blockers} />}
                        {meeting.notes && <NoteBlock label="Ghi chú" text={meeting.notes} />}
                      </div>
                    )}

                    {/* Kết luận — callout nổi bật vì là kết quả chốt */}
                    {meeting.conclusion && (
                      <div className="flex gap-2 rounded-lg border border-green-200 bg-green-50/50 px-3 py-2">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 shrink-0 text-green-600"><path d="M20 6L9 17l-5-5" /></svg>
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-green-700">Kết luận</p>
                          <p className="mt-0.5 text-[12px] leading-relaxed text-slate-700">{meeting.conclusion}</p>
                        </div>
                      </div>
                    )}

                    {meeting.actionItems.length > 0 && (
                      <div>
                        <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          Action ({doneActions}/{meeting.actionItems.length})
                        </p>
                        <div className="divide-y divide-slate-100 rounded-lg border border-slate-100">
                          {meeting.actionItems.map((item) => {
                            const overdue = isOverdue(item.dueDate, item.status);
                            return (
                              <div key={item.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                                <div className="min-w-0">
                                  <p className="truncate text-[13px] text-slate-700">{item.title}</p>
                                  <p className="text-[11px] text-slate-500">
                                    {item.assignee ? (
                                      <UserCardTrigger userId={item.assignee.id} name={item.assignee.name} className="inline rounded">
                                        <span className="hover:underline">{item.assignee.name}</span>
                                      </UserCardTrigger>
                                    ) : (
                                      "Chưa giao"
                                    )}
                                    {item.dueDate && (
                                      <span className={overdue ? "ml-1 font-medium text-red-500" : "ml-1"}>· hạn {fmtDate(item.dueDate)}</span>
                                    )}
                                  </p>
                                </div>
                                <div className="flex shrink-0 items-center gap-1">
                                  <span className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[11px] font-medium ${ACTION_STATUS_BADGE[item.status]}`}>
                                    {ACTION_STATUS_LABEL[item.status]}
                                  </span>
                                  {canManage && item.status !== "DONE" && item.status !== "CANCELLED" && (
                                    <button type="button" onClick={() => handleActionStatus(item.id, "DONE")} disabled={pendingId === item.id}
                                      className="rounded-md px-1.5 py-0.5 text-[11px] font-medium text-green-600 transition-colors hover:bg-green-50 disabled:opacity-50">
                                      Xong
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <MeetingDialog
        open={dialogOpen}
        goalId={goalId}
        goalTitle={goalTitle}
        users={users}
        onClose={() => setDialogOpen(false)}
      />

      {completing && (
        <ConclusionDialog
          meeting={completing}
          onClose={() => setCompleting(null)}
          onDone={() => {
            setCompleting(null);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

/** Một mục bối cảnh: nhãn nhỏ in hoa phía trên, nội dung phía dưới → tách bạch, dễ đọc. */
function NoteBlock({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
      <p className="mt-0.5 text-[12px] leading-relaxed text-slate-600">{text}</p>
    </div>
  );
}

interface ConclusionDialogProps {
  meeting: Meeting;
  onClose: () => void;
  onDone: () => void;
}

function ConclusionDialog({ meeting, onClose, onDone }: ConclusionDialogProps) {
  const [conclusion, setConclusion] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    try {
      await setMeetingStatus({
        meetingId: meeting.id,
        status: "COMPLETED",
        conclusion: conclusion.trim() || undefined,
      });
      toast.success("Đã hoàn thành meeting");
      onDone();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không thể cập nhật"));
    } finally {
      setSaving(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={onClose} />
      <div className="relative w-[min(92vw,480px)] rounded-xl border border-slate-200 bg-white p-5 shadow-2xl">
        <h3 className="text-[15px] font-semibold text-slate-900">Hoàn thành meeting</h3>
        <p className="mt-0.5 truncate text-[13px] text-slate-500">{meeting.title}</p>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="space-y-1.5">
            <Label className="text-[13px] font-medium text-slate-700">Kết luận (tùy chọn)</Label>
            <Textarea
              value={conclusion}
              onChange={(e) => setConclusion(e.target.value)}
              rows={4}
              autoFocus
              placeholder="Tóm tắt quyết định và hướng xử lý"
              className="border-slate-200 bg-slate-50/50 text-sm focus:border-blue-500 focus:bg-white"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              Hủy
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={saving}
              className="bg-green-600 text-white hover:bg-green-700"
            >
              {saving ? "Đang lưu..." : "Hoàn thành"}
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
