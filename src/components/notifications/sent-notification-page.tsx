"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { formatDate } from "@/lib/format-date";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CustomSelect } from "@/components/custom-select";
import { OptionAvatar } from "@/components/ui/person-option";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { sendNotification } from "@/actions/notifications";
import { actionErrorMessage } from "@/lib/action-error";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";

interface User {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

interface SentGroup {
  type: string;
  title: string;
  message: string;
  link: string | null;
  createdAt: Date;
  recipients: { id: string; name: string; read: boolean }[];
}

const TYPE_BADGE: Record<string, { bg: string; label: string }> = {
  admin_message: { bg: "bg-red-50 text-red-700", label: "Admin" },
  bug_assigned: { bg: "bg-blue-50 text-blue-700", label: "Assigned" },
  bug_status: { bg: "bg-amber-50 text-amber-700", label: "Status" },
  bug_comment: { bg: "bg-violet-50 text-violet-700", label: "Comment" },
  testcase_comment: { bg: "bg-violet-50 text-violet-700", label: "Comment" },
  goal_comment: { bg: "bg-violet-50 text-violet-700", label: "Comment" },
  goal_update: { bg: "bg-emerald-50 text-emerald-700", label: "Goal update" },
  goal_meeting_scheduled: { bg: "bg-blue-50 text-blue-700", label: "Goal meeting" },
  goal_action_assigned: { bg: "bg-amber-50 text-amber-700", label: "Goal action" },
  calendar_block: { bg: "bg-sky-50 text-sky-700", label: "Calendar" },
  testcase_round: { bg: "bg-green-50 text-green-700", label: "Test Round" },
};

/** `canSend` = RBAC notifications.send (nút "Add Notification"); sendNotification kiểm lại ở server. */
export function SentNotificationPage({ users, history, canSend }: { users: User[]; history: SentGroup[]; canSend: boolean }) {
  const router = useRouter();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [sending, setSending] = useState(false);

  // Filters
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [recipientFilter, setRecipientFilter] = useState("all");

  // All unique recipient names
  const allRecipients = [...new Set(history.flatMap((h) => h.recipients.map((r) => r.name)))].sort();
  // Lọc theo TÊN người nhận → avatar lấy theo id người nhận trong danh sách user.
  const avatarById = new Map(users.map((u) => [u.id, u.avatarUrl ?? null]));
  const recipientAvatar = new Map(history.flatMap((h) => h.recipients.map((r) => [r.name, avatarById.get(r.id) ?? null] as const)));
  const allTypes = [...new Set(history.map((h) => h.type))];

  const filtered = history.filter((item) => {
    if (search && !item.title.toLowerCase().includes(search.toLowerCase()) && !item.message.toLowerCase().includes(search.toLowerCase())) return false;
    if (typeFilter !== "all" && item.type !== typeFilter) return false;
    if (recipientFilter !== "all" && !item.recipients.some((r) => r.name === recipientFilter)) return false;
    return true;
  });

  // Form state
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [link, setLink] = useState("");
  const [target, setTarget] = useState<"all" | "selected">("all");
  const [selectedUsers, setSelectedUsers] = useState<Set<string>>(new Set());

  function toggleUser(id: string) {
    setSelectedUsers((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !message.trim()) return;
    if (target === "selected" && selectedUsers.size === 0) {
      toast.error("Select at least one user");
      return;
    }

    setSending(true);
    try {
      const result = await sendNotification({
        title: title.trim(),
        message: message.trim(),
        link: link.trim() || undefined,
        target,
        userIds: target === "selected" ? [...selectedUsers] : undefined,
      });
      toast.success(`Sent to ${result.sent} users`);
      setDialogOpen(false);
      setTitle("");
      setMessage("");
      setLink("");
      setSelectedUsers(new Set());
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Failed to send"));
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200/60 bg-white p-3 shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <svg className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="8" />
            <path d="M21 21l-4.35-4.35" strokeLinecap="round" />
          </svg>
          <Input
            placeholder="Search..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 border-slate-200 bg-slate-50/50 pl-9 text-[13px] focus:border-blue-500 focus:bg-white"
          />
        </div>
        <div className="w-[130px]">
          <CustomSelect
            value={typeFilter}
            onChange={setTypeFilter}
            placeholder="All Types"
            options={[
              { value: "all", label: "All Types" },
              ...allTypes.map((t) => ({ value: t, label: TYPE_BADGE[t]?.label ?? t })),
            ]}
          />
        </div>
        <div className="w-[150px]">
          <CustomSelect
            value={recipientFilter}
            onChange={setRecipientFilter}
            placeholder="All Recipients"
            menuMinWidth={200}
            options={[
              { value: "all", label: "All Recipients" },
              ...allRecipients.map((n) => ({ value: n, label: n, leading: <OptionAvatar name={n} avatarUrl={recipientAvatar.get(n)} /> })),
            ]}
          />
        </div>
        {canSend && (
          <div className="ml-auto">
            <Button
              onClick={() => setDialogOpen(true)}
              className="h-9 bg-blue-600 text-[13px] font-medium shadow-sm hover:bg-blue-700"
            >
              Add Notification
            </Button>
          </div>
        )}
      </div>

      {/* History table */}
      <div className="overflow-hidden rounded-xl border border-slate-200/60 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
        <Table>
          <TableHeader>
            <TableRow className="border-slate-100 bg-slate-50/50 hover:bg-slate-50/50">
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Type</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Title</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Recipients</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Read</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Sent</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-12 text-center text-[13px] text-slate-400">
                  No notifications sent yet
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((item, i) => (
                <TableRow key={i} className="border-slate-100 hover:bg-slate-50/80">
                  <TableCell>
                    <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${TYPE_BADGE[item.type]?.bg ?? "bg-slate-100 text-slate-600"}`}>
                      {TYPE_BADGE[item.type]?.label ?? item.type}
                    </span>
                  </TableCell>
                  <TableCell>
                    <p className="text-[13px] font-medium text-slate-800">{item.title}</p>
                    <p className="mt-0.5 max-w-[250px] truncate text-[11px] text-slate-500">{item.message}</p>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {item.recipients.slice(0, 5).map((r, j) => (
                        <UserCardTrigger key={j} userId={r.id} name={r.name}>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-medium hover:underline ${
                              r.read
                                ? "bg-green-50 text-green-700"
                                : "bg-slate-100 text-slate-600"
                            }`}
                            title={r.read ? `${r.name} — read` : `${r.name} — unread`}
                          >
                            {r.name}
                            {r.read && " ✓"}
                          </span>
                        </UserCardTrigger>
                      ))}
                      {item.recipients.length > 5 && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500">+{item.recipients.length - 5}</span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-[13px] text-slate-500">
                    {item.recipients.filter(r => r.read).length}/{item.recipients.length}
                  </TableCell>
                  <TableCell className="text-[13px] text-slate-400">{formatDate(item.createdAt)}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Send dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-slate-900">Add Notification</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSend} className="space-y-4">
            <div className="space-y-2">
              <Label className="text-[13px] font-medium text-slate-700">Title</Label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                placeholder="Notification title"
                className="h-10 border-slate-200 bg-slate-50/50 text-sm focus:border-blue-500 focus:bg-white"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-[13px] font-medium text-slate-700">Message</Label>
              <Textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                required
                rows={3}
                placeholder="Notification message..."
                className="border-slate-200 bg-slate-50/50 text-sm focus:border-blue-500 focus:bg-white"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-[13px] font-medium text-slate-700">
                Link <span className="font-normal text-slate-400">(optional)</span>
              </Label>
              <Input
                value={link}
                onChange={(e) => setLink(e.target.value)}
                placeholder="/bugs/abc123"
                className="h-10 border-slate-200 bg-slate-50/50 text-sm focus:border-blue-500 focus:bg-white"
              />
            </div>

            {/* Recipients */}
            <div className="space-y-3">
              <Label className="text-[13px] font-medium text-slate-700">Recipients</Label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setTarget("all")}
                  className={`flex-1 rounded-lg border px-3 py-2 text-[13px] font-medium transition-all ${
                    target === "all" ? "border-blue-500 bg-blue-50 text-blue-700" : "border-slate-200 text-slate-600 hover:border-slate-300"
                  }`}
                >
                  All Users
                </button>
                <button
                  type="button"
                  onClick={() => setTarget("selected")}
                  className={`flex-1 rounded-lg border px-3 py-2 text-[13px] font-medium transition-all ${
                    target === "selected" ? "border-blue-500 bg-blue-50 text-blue-700" : "border-slate-200 text-slate-600 hover:border-slate-300"
                  }`}
                >
                  Select Users
                </button>
              </div>

              {target === "selected" && (
                <div className="max-h-[180px] space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
                  {users.map((user) => {
                    const checked = selectedUsers.has(user.id);
                    return (
                      <button
                        key={user.id}
                        type="button"
                        onClick={() => toggleUser(user.id)}
                        className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-1.5 text-left transition-colors ${checked ? "bg-blue-50" : "hover:bg-slate-50"}`}
                      >
                        <div className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${checked ? "border-blue-500 bg-blue-500" : "border-slate-300"}`}>
                          {checked && (
                            <svg width="10" height="10" viewBox="0 0 16 16" fill="none">
                              <path d="M3 8L6.5 11.5L13 4.5" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                            </svg>
                          )}
                        </div>
                        <OptionAvatar name={user.name} avatarUrl={user.avatarUrl} />
                        <span className={`text-[13px] ${checked ? "font-medium text-blue-700" : "text-slate-700"}`}>{user.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} className="h-10 border-slate-200 px-4 text-[13px] text-slate-600 hover:bg-slate-50">
                Cancel
              </Button>
              <Button type="submit" disabled={sending} className="h-10 bg-blue-600 px-4 text-[13px] font-medium shadow-sm hover:bg-blue-700">
                {sending ? "Sending..." : "Send"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
