"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { UserPlus, X, LogOut, Search, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { addToChannel, removeFromChannel, leaveChannel, getChannel, deleteChannel } from "@/actions/chat";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { canDeleteChannel } from "@/lib/chat-channel-delete-model";
import { forgetChannelDeletedHere, noteChannelDeletedHere } from "@/components/chat/deleted-channels";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { roleBadgeClass, roleBadgeText } from "@/components/chat/role-badge";
import { toast } from "sonner";
import { actionErrorMessage } from "@/lib/action-error";

interface ChannelMember {
  user: { id: string; name: string | null; role: string; avatarUrl?: string | null };
}

interface ChannelMembersDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channelId: string;
  channelName: string;
  members: ChannelMember[];
  /** PUBLIC / PRIVATE (dialog không mở cho DM; DM cũng không bao giờ có nút xoá). */
  channelType: string;
  users: { id: string; name: string | null; avatarUrl?: string | null }[];
  currentUserId: string;
  /** chat.manage (cờ server từ getChannel) — thêm / gỡ thành viên mọi kênh. */
  canModerate: boolean;
}


function Avatar({ name, avatarUrl }: { name: string | null; avatarUrl?: string | null }) {
  return (
    <UserAvatar name={name} avatarUrl={avatarUrl}
      className="flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[10px] font-bold text-slate-600" />
  );
}

export function ChannelMembersDialog({
  open,
  onOpenChange,
  channelId,
  channelName,
  members,
  channelType,
  users,
  currentUserId,
  canModerate,
}: ChannelMembersDialogProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  // Người tạo kênh (được gỡ người khác): props không mang createdById → hỏi getChannel khi mở dialog. Gắn theo
  // channelId để đổi kênh không dùng nhầm kết quả cũ.
  const [creator, setCreator] = useState<{ channelId: string; createdById: string | null } | null>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    getChannel(channelId)
      .then((ch) => { if (alive) setCreator({ channelId, createdById: ch?.createdById ?? null }); })
      // Không đọc được → coi như không phải người tạo (ẩn nút gỡ); server vẫn là nơi quyết định quyền.
      .catch(() => { if (alive) setCreator({ channelId, createdById: null }); });
    return () => { alive = false; };
  }, [open, channelId]);

  // Luật của server (actions/chat.ts): thêm người cần là thành viên / người tạo / người quản lý Chat (chat.manage — ADMIN
  // luôn có; người ngoài chỉ tự tham gia kênh PUBLIC); gỡ người khác cần người tạo kênh hoặc người quản lý Chat; gỡ chính
  // mình = rời kênh. Dialog không mở cho DM.
  const self = members.find((m) => m.user.id === currentUserId);
  const isCreator = creator?.channelId === channelId && creator.createdById === currentUserId;
  const canAddOthers = Boolean(self) || canModerate || isCreator;
  const canRemoveOthers = canModerate || isCreator;
  // Xoá nhóm (EXC-1562): người tạo / quản lý Chat, không cho DM. Server kiểm lại + chặn nhóm nhận tin báo đơn / dịch vụ.
  const canDelete = canDeleteChannel({ type: channelType, createdById: isCreator ? currentUserId : null }, currentUserId, canModerate);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const memberIds = useMemo(() => new Set(members.map((m) => m.user.id)), [members]);
  const addable = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users
      .filter((u) => !memberIds.has(u.id))
      .filter((u) => canAddOthers || u.id === currentUserId)
      .filter((u) => !q || (u.name ?? "").toLowerCase().includes(q))
      .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
  }, [users, memberIds, search, canAddOthers, currentUserId]);

  async function run(key: string, fn: () => Promise<void>, ok: string) {
    setBusy(key);
    try {
      await fn();
      toast.success(ok);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Có lỗi xảy ra"));
    } finally {
      setBusy(null);
    }
  }

  const handleAdd = (userId: string) =>
    run(
      `add:${userId}`,
      () => addToChannel(channelId, userId),
      userId === currentUserId ? "Đã tham gia kênh" : "Đã thêm thành viên",
    );
  const handleRemove = (userId: string) =>
    run(`rm:${userId}`, () => removeFromChannel(channelId, userId), "Đã gỡ thành viên");
  const handleLeave = () =>
    run("leave", async () => {
      await leaveChannel(channelId);
      onOpenChange(false);
      router.push("/chat");
    }, "Đã rời kênh");

  // Hộp xác nhận nằm ngoài Dialog (base-ui giữ focus / bắt bấm ngoài) → đóng hộp Thành viên trước khi hỏi.
  const askDelete = () => {
    onOpenChange(false);
    setConfirmDelete(true);
  };
  const cancelDelete = () => {
    setConfirmDelete(false);
    onOpenChange(true);
  };
  async function handleDelete() {
    setDeleting(true);
    noteChannelDeletedHere(channelId);
    try {
      await deleteChannel(channelId);
      setConfirmDelete(false);
      toast.success("Đã xoá nhóm");
      router.push("/chat");
    } catch (err) {
      forgetChannelDeletedHere(channelId);
      setConfirmDelete(false);
      toast.error(actionErrorMessage(err, "Không xoá được nhóm"));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[80vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-md">
        <DialogHeader className="border-b border-slate-100 px-5 py-4">
          <DialogTitle className="text-[15px]">Thành viên · #{channelName}</DialogTitle>
          <DialogDescription className="text-[12px]">
            {canRemoveOthers
              ? "Thêm hoặc gỡ người tham gia kênh này."
              : canAddOthers
                ? "Thêm người vào kênh. Chỉ người tạo kênh hoặc người quản lý Chat mới gỡ được thành viên."
                : "Bạn chưa ở trong kênh này. Tham gia để thêm người khác."}
          </DialogDescription>
        </DialogHeader>

        {/* Current members */}
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Trong kênh ({members.length})
          </p>
          <ul className="space-y-0.5">
            {members.map((m) => {
              const isSelf = m.user.id === currentUserId;
              return (
                <li key={m.user.id} className="flex items-center gap-2.5 rounded-lg px-3 py-1.5 hover:bg-slate-50">
                  {/* Avatar + tên → thẻ hồ sơ */}
                  <UserCardTrigger userId={m.user.id} name={m.user.name} className="min-w-0 flex-1 gap-2.5">
                    <Avatar name={m.user.name} avatarUrl={m.user.avatarUrl} />
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-slate-800 hover:underline">
                      {m.user.name ?? "Không tên"}
                      {isSelf && <span className="ml-1 text-[11px] font-normal text-slate-400">(bạn)</span>}
                    </span>
                  </UserCardTrigger>
                  <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${roleBadgeClass(m.user.role)}`}>
                    {roleBadgeText(m.user.role)}
                  </span>
                  {isSelf ? (
                    <button
                      type="button"
                      onClick={handleLeave}
                      disabled={busy != null}
                      title="Rời kênh"
                      className="flex size-6 shrink-0 items-center justify-center rounded text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                    >
                      <LogOut className="size-3.5" />
                    </button>
                  ) : canRemoveOthers ? (
                    <button
                      type="button"
                      onClick={() => handleRemove(m.user.id)}
                      disabled={busy != null}
                      title="Gỡ khỏi kênh"
                      className="flex size-6 shrink-0 items-center justify-center rounded text-slate-300 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                    >
                      <X className="size-3.5" />
                    </button>
                  ) : (
                    <span className="size-6 shrink-0" aria-hidden />
                  )}
                </li>
              );
            })}
          </ul>

          {/* Add members */}
          <p className="px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            {canAddOthers ? "Thêm thành viên" : "Tham gia kênh"}
          </p>
          {canAddOthers && <div className="px-3 pb-1.5">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm người…"
                className="h-8 w-full rounded-md border border-slate-200 bg-slate-50/50 pl-8 pr-2.5 text-[13px] text-slate-700 outline-none transition-colors focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
          </div>}
          {addable.length === 0 ? (
            <p className="px-3 py-3 text-center text-[12px] text-slate-400">
              {search ? "Không tìm thấy ai." : canAddOthers ? "Mọi người đã ở trong kênh." : "Không có ai để thêm."}
            </p>
          ) : (
            <ul className="space-y-0.5">
              {addable.slice(0, 20).map((u) => (
                <li key={u.id} className="flex items-center gap-2.5 rounded-lg px-3 py-1.5 hover:bg-slate-50">
                  <Avatar name={u.name} avatarUrl={u.avatarUrl} />
                  <span className="min-w-0 flex-1 truncate text-[13px] text-slate-700">{u.name ?? "Không tên"}</span>
                  <button
                    type="button"
                    onClick={() => handleAdd(u.id)}
                    disabled={busy != null}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 transition-colors hover:bg-blue-100 disabled:opacity-40"
                  >
                    <UserPlus className="size-3" /> {u.id === currentUserId ? "Tham gia" : "Thêm"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {canDelete && (
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
            <p className="text-[12px] text-slate-400">Xoá nhóm cùng toàn bộ tin nhắn và file.</p>
            <button
              type="button"
              onClick={askDelete}
              disabled={busy != null}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-rose-200 px-2.5 py-1.5 text-[12px] font-semibold text-rose-600 transition-colors hover:bg-rose-50 disabled:opacity-40"
            >
              <Trash2 className="size-3.5" /> Xoá nhóm
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
    <ConfirmDialog
      open={confirmDelete}
      variant="danger"
      title={`Xoá nhóm #${channelName}?`}
      description={"Toàn bộ tin nhắn và file của nhóm sẽ bị xoá vĩnh viễn, không khôi phục được.\nNhóm sẽ biến mất khỏi danh sách của mọi thành viên."}
      confirmLabel="Xoá nhóm"
      cancelLabel="Huỷ"
      busy={deleting}
      busyLabel="Đang xoá…"
      onConfirm={() => void handleDelete()}
      onCancel={cancelDelete}
    />
    </>
  );
}
