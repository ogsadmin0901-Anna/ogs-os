"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { createKeyResultMeeting, setKeyResultMeetingStatus, deleteKeyResultMeeting } from "@/actions/goal-kr-detail";
import { UserAvatar } from "@/components/ui/user-avatar";
import { OptionAvatar } from "@/components/ui/person-option";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";

interface KrMeeting {
  id: string;
  title: string;
  scheduledAt: Date | string;
  status: string;
  notes: string | null;
  blockers: string | null;
  conclusion: string | null;
  meetingUrl: string | null;
  createdBy: { id: string; name: string | null };
  attendees: { user: { id: string; name: string | null; avatarUrl?: string | null } }[];
}

const STATUS_META: Record<string, { label: string; cls: string }> = {
  SCHEDULED: { label: "Đã lên lịch", cls: "bg-blue-50 text-blue-700 border-blue-200" },
  COMPLETED: { label: "Đã họp", cls: "bg-green-50 text-green-700 border-green-200" },
  CANCELLED: { label: "Đã huỷ", cls: "bg-slate-100 text-slate-500 border-slate-200" },
};

function fmtDT(d: Date | string): string {
  const dt = new Date(d);
  return `${dt.getDate()}/${dt.getMonth() + 1}/${dt.getFullYear()} · ${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
}

const AVATAR_COLORS = ["bg-blue-500", "bg-violet-500", "bg-emerald-500", "bg-amber-500", "bg-rose-500", "bg-cyan-500"];
const av = (name: string) => {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
};

interface Props {
  keyResultId: string;
  meetings: KrMeeting[];
  users: { id: string; name: string | null; avatarUrl?: string | null }[];
  canManage: boolean;
  onChanged?: () => void;
}

export function KrMeetingsSection({ keyResultId, meetings, users, canManage, onChanged }: Props) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState("");
  const [notes, setNotes] = useState("");
  const [attendeeIds, setAttendeeIds] = useState<string[]>([]);
  const [concl, setConcl] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<KrMeeting | null>(null);

  function refresh() {
    onChanged?.();
    router.refresh();
  }

  async function run(fn: () => Promise<void>, ok: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      refresh();
    } catch (e) {
      toast.error(actionErrorMessage(e, "Có lỗi xảy ra"));
    } finally {
      setBusy(false);
    }
  }

  const add = () => {
    if (!title.trim() || !when) {
      toast.error("Nhập tiêu đề + ngày giờ");
      return;
    }
    run(async () => {
      await createKeyResultMeeting({ keyResultId, title, scheduledAt: new Date(when).toISOString(), notes, attendeeIds });
      setTitle("");
      setWhen("");
      setNotes("");
      setAttendeeIds([]);
      setAdding(false);
    }, "Đã thêm buổi review");
  };

  const toggleAttendee = (id: string) =>
    setAttendeeIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  return (
    <div className="space-y-2">
      {meetings.length === 0 && !adding && (
        <p className="py-2 text-center text-[12px] text-slate-400">Chưa có buổi review nào</p>
      )}

      {meetings.map((m) => {
        const meta = STATUS_META[m.status] ?? STATUS_META.SCHEDULED;
        return (
          <div key={m.id} className="rounded-lg border border-slate-100 p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[13px] font-semibold text-slate-800">{m.title}</span>
                  <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-semibold ${meta.cls}`}>{meta.label}</span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">🗓 {fmtDT(m.scheduledAt)}</div>
              </div>
              {canManage && (
                <button type="button" onClick={() => setConfirmDelete(m)} disabled={busy}
                  aria-label={`Xoá buổi review ${m.title}`} title="Xoá buổi review"
                  className="shrink-0 rounded p-1 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40 disabled:cursor-not-allowed">
                  <Trash2 className="size-3.5" aria-hidden />
                </button>
              )}
            </div>

            {m.notes && <p className="mt-1.5 whitespace-pre-wrap text-[12px] text-slate-600">{m.notes}</p>}
            {m.blockers && <p className="mt-1 text-[11px] text-amber-700">⚠ {m.blockers}</p>}
            {m.attendees.length > 0 && (
              <div className="mt-1.5 flex items-center -space-x-1.5">
                {m.attendees.map((a) => (
                  <UserCardTrigger key={a.user.id} userId={a.user.id} name={a.user.name}>
                    <UserAvatar name={a.user.name ?? "?"} avatarUrl={a.user.avatarUrl} title={a.user.name ?? ""}
                      className={`flex size-5 items-center justify-center rounded-full border border-white text-[7px] font-bold text-white ${av(a.user.name ?? "?")}`} />
                  </UserCardTrigger>
                ))}
              </div>
            )}
            {m.conclusion && (
              <div className="mt-1.5 rounded-md bg-green-50/60 px-2 py-1 text-[11px] text-green-800">
                <span className="font-semibold">Kết luận:</span> {m.conclusion}
              </div>
            )}

            {/* Kết thúc / huỷ buổi đã lên lịch */}
            {canManage && m.status === "SCHEDULED" && (
              <div className="mt-2 space-y-1.5 border-t border-slate-100 pt-2">
                <textarea
                  value={concl[m.id] ?? ""}
                  onChange={(e) => setConcl((p) => ({ ...p, [m.id]: e.target.value }))}
                  rows={1}
                  placeholder="Kết luận buổi review (khi kết thúc)…"
                  className="w-full resize-none rounded-md border border-slate-200 bg-slate-50/50 px-2 py-1 text-[12px] outline-none focus:border-blue-500 focus:bg-white"
                />
                <div className="flex gap-1.5">
                  <button disabled={busy} onClick={() => run(async () => { await setKeyResultMeetingStatus({ meetingId: m.id, status: "COMPLETED", conclusion: concl[m.id] ?? "" }); }, "Đã kết thúc")}
                    className="rounded-md bg-green-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-green-700 disabled:opacity-40">
                    Kết thúc
                  </button>
                  <button disabled={busy} onClick={() => run(async () => { await setKeyResultMeetingStatus({ meetingId: m.id, status: "CANCELLED" }); }, "Đã huỷ")}
                    className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-50 disabled:opacity-40">
                    Huỷ buổi
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}

      {canManage && (adding ? (
        <div className="space-y-2 rounded-lg border border-blue-200 bg-blue-50/30 p-3">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Tiêu đề buổi review" autoFocus
            className="h-8 w-full rounded-md border border-slate-200 px-2.5 text-[13px] outline-none focus:border-blue-500" />
          <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)}
            className="h-8 w-full rounded-md border border-slate-200 px-2.5 text-[13px] outline-none focus:border-blue-500" />
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="Ghi chú / agenda (tuỳ chọn)"
            className="w-full resize-none rounded-md border border-slate-200 px-2.5 py-1.5 text-[13px] outline-none focus:border-blue-500" />
          <div className="flex flex-wrap gap-1">
            {users.map((u) => {
              const on = attendeeIds.includes(u.id);
              return (
                <button key={u.id} type="button" onClick={() => toggleAttendee(u.id)}
                  className={`inline-flex items-center gap-1 rounded-full border py-0.5 pl-0.5 pr-2 text-[11px] transition-colors ${on ? "border-blue-500 bg-blue-500 text-white" : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}>
                  <OptionAvatar name={u.name ?? ""} avatarUrl={u.avatarUrl} className="h-4 w-4 text-[7px]" />
                  {u.name}
                </button>
              );
            })}
          </div>
          <div className="flex gap-2">
            <button onClick={add} disabled={busy} className="rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:opacity-40">Thêm</button>
            <button onClick={() => setAdding(false)} className="rounded-md px-2 py-1.5 text-[12px] text-slate-500 hover:text-slate-700">Huỷ</button>
          </div>
        </div>
      ) : (
        <button onClick={() => setAdding(true)}
          className="w-full rounded-lg border border-dashed border-slate-300 py-2 text-[12px] font-medium text-slate-400 transition-colors hover:border-blue-300 hover:bg-blue-50/30 hover:text-blue-600">
          + Thêm buổi review
        </button>
      ))}

      <ConfirmDialog
        open={confirmDelete !== null}
        title="Xoá buổi review?"
        description={confirmDelete ? `“${confirmDelete.title}” cùng ghi chú, người dự và kết luận sẽ bị xoá vĩnh viễn.` : undefined}
        confirmLabel="Xoá"
        cancelLabel="Huỷ"
        variant="danger"
        onConfirm={() => {
          const target = confirmDelete;
          setConfirmDelete(null);
          if (target) run(async () => deleteKeyResultMeeting(target.id), "Đã xoá buổi review");
        }}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}
