"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { OptionAvatar } from "@/components/ui/person-option";
import { createGoalMeeting } from "@/actions/goal-meetings";
import { actionErrorMessage } from "@/lib/action-error";

export interface MeetingUser {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

interface MeetingDialogProps {
  open: boolean;
  goalId: string;
  goalTitle: string;
  users: MeetingUser[];
  /** Prefill slippage (vd từ banner off-track). */
  defaultSlippageReason?: string;
  onClose: () => void;
}

function defaultScheduledAt(): string {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  d.setHours(d.getHours() + 1, 0, 0, 0);
  return d.toISOString().slice(0, 16);
}

/** Modal tạo meeting review (createPortal) — createGoalMeeting. */
export function MeetingDialog({
  open,
  goalId,
  goalTitle,
  users,
  defaultSlippageReason,
  onClose,
}: MeetingDialogProps) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [scheduledAt, setScheduledAt] = useState(defaultScheduledAt());
  const [slippageReason, setSlippageReason] = useState("");
  const [blockers, setBlockers] = useState("");
  const [notes, setNotes] = useState("");
  const [meetingUrl, setMeetingUrl] = useState("");
  const [attendeeIds, setAttendeeIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setScheduledAt(defaultScheduledAt());
    setSlippageReason(defaultSlippageReason ?? "");
    setBlockers("");
    setNotes("");
    setMeetingUrl("");
    setAttendeeIds([]);
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open, defaultSlippageReason, onClose]);

  if (!open) return null;

  function toggleAttendee(id: string) {
    setAttendeeIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Cần nhập tiêu đề meeting");
      return;
    }
    if (!scheduledAt) {
      toast.error("Cần chọn thời gian");
      return;
    }
    setSaving(true);
    try {
      await createGoalMeeting({
        goalId,
        title: title.trim(),
        scheduledAt: new Date(scheduledAt),
        slippageReason: slippageReason.trim() || undefined,
        blockers: blockers.trim() || undefined,
        notes: notes.trim() || undefined,
        meetingUrl: meetingUrl.trim() || undefined,
        attendeeIds,
      });
      toast.success("Đã tạo meeting");
      onClose();
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không thể tạo meeting"));
    } finally {
      setSaving(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={onClose} />
      <div className="relative max-h-[90vh] w-[min(92vw,640px)] overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-2xl">
        <h3 className="text-[15px] font-semibold text-slate-900">Tạo meeting review</h3>
        <p className="mt-0.5 truncate text-[13px] text-slate-500">{goalTitle}</p>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="mt-title" className="text-[13px] font-medium text-slate-700">
              Tiêu đề *
            </Label>
            <Input
              id="mt-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              autoFocus
              placeholder="VD: Review tiến độ goal Q2"
              className="h-10 border-slate-200 bg-slate-50/50 text-sm focus:border-blue-500 focus:bg-white"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="mt-when" className="text-[13px] font-medium text-slate-700">
              Thời gian *
            </Label>
            <Input
              id="mt-when"
              type="datetime-local"
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
              className="h-10 border-slate-200 bg-slate-50/50 text-sm focus:border-blue-500 focus:bg-white"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="mt-meet" className="text-[13px] font-medium text-slate-700">
              Google Meet
            </Label>
            <div className="flex gap-2">
              <Input
                id="mt-meet"
                value={meetingUrl}
                onChange={(e) => setMeetingUrl(e.target.value)}
                placeholder="Dán link Meet (https://meet.google.com/...)"
                className="h-10 flex-1 border-slate-200 bg-slate-50/50 text-sm focus:border-blue-500 focus:bg-white"
              />
              <button
                type="button"
                onClick={() => window.open("https://meet.google.com/new", "_blank", "noopener,noreferrer")}
                className="flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-[13px] font-medium text-slate-600 transition-colors hover:bg-slate-50"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M15 10l4.5-2.5v9L15 14M3 7a2 2 0 012-2h8a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" /></svg>
                Tạo Meet
              </button>
            </div>
            <p className="text-[11px] text-slate-400">Bấm “Tạo Meet” → Google mở phòng mới → copy link dán vào ô trên.</p>
          </div>

          <div className="space-y-1.5">
            <Label className="text-[13px] font-medium text-slate-700">Người tham gia</Label>
            {users.length === 0 ? (
              <p className="text-[12px] text-slate-400">Không có thành viên để chọn.</p>
            ) : (
              <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50/40 p-1.5">
                <div className="grid grid-cols-2 gap-1">
                  {users.map((u) => {
                    const checked = attendeeIds.includes(u.id);
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => toggleAttendee(u.id)}
                        aria-pressed={checked}
                        className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors ${
                          checked
                            ? "bg-blue-50 text-blue-700"
                            : "text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        <span
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                            checked ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 bg-white"
                          }`}
                        >
                          {checked && (
                            <svg width="11" height="11" viewBox="0 0 16 16" fill="none">
                              <path
                                d="M3 8L6.5 11.5L13 4.5"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          )}
                        </span>
                        <OptionAvatar name={u.name} avatarUrl={u.avatarUrl} />
                        <span className="truncate">{u.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {attendeeIds.length > 0 && (
              <p className="text-[12px] text-slate-400">Đã chọn {attendeeIds.length} người</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="mt-slip" className="text-[13px] font-medium text-slate-700">
              Lý do chậm tiến độ
            </Label>
            <Textarea
              id="mt-slip"
              value={slippageReason}
              onChange={(e) => setSlippageReason(e.target.value)}
              rows={2}
              className="border-slate-200 bg-slate-50/50 text-sm focus:border-blue-500 focus:bg-white"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="mt-block" className="text-[13px] font-medium text-slate-700">
              Khó khăn
            </Label>
            <Textarea
              id="mt-block"
              value={blockers}
              onChange={(e) => setBlockers(e.target.value)}
              rows={2}
              className="border-slate-200 bg-slate-50/50 text-sm focus:border-blue-500 focus:bg-white"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="mt-notes" className="text-[13px] font-medium text-slate-700">
              Ghi chú
            </Label>
            <Textarea
              id="mt-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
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
              className="bg-blue-600 text-white hover:bg-blue-700"
            >
              {saving ? "Đang lưu..." : "Tạo meeting"}
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
