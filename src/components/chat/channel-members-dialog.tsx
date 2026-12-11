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
import { PresenceDot } from "@/components/users/online-dot";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { roleBadgeClass, roleBadgeText } from "@/components/chat/role-badge";
import { toast } from "sonner";
import { actionErrorMessage } from "@/lib/action-error";
import { useTranslations } from "next-intl";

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


/** Avatar + chấm Online (OGS-147). */
function Avatar({ userId, name, avatarUrl }: { userId: string; name: string | null; avatarUrl?: string | null }) {
  return (
    <UserAvatar name={name} avatarUrl={avatarUrl}
      className="flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[10px] font-bold text-slate-600">
      <PresenceDot userId={userId} />
    </UserAvatar>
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
  const t = useTranslations("components.chat.channelMembersDialog");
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
      toast.error(actionErrorMessage(err, t("coLoiXayRa")));
    } finally {
      setBusy(null);
    }
  }

  const handleAdd = (userId: string) =>
    run(
      `add:${userId}`,
      () => addToChannel(channelId, userId),
      userId === currentUserId ? t("daThamGiaKenh") : t("daThemThanhVien"),
    );
  const handleRemove = (userId: string) =>
    run(`rm:${userId}`, () => removeFromChannel(channelId, userId), t("daGoThanhVien"));
  const handleLeave = () =>
    run("leave", async () => {
      await leaveChannel(channelId);
      onOpenChange(false);
      router.push("/chat");
    }, t("daRoiKenh"));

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
      toast.success(t("daXoaNhom"));
      router.push("/chat");
    } catch (err) {
      forgetChannelDeletedHere(channelId);
      setConfirmDelete(false);
      toast.error(actionErrorMessage(err, t("khongXoaDuocNhom")));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[80vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-md">
        <DialogHeader className="border-b border-slate-100 px-5 py-4">
          <DialogTitle className="text-[15px]">{t("thanhVien", { channelName })}</DialogTitle>
          <DialogDescription className="text-[12px]">
            {canRemoveOthers
              ? t("themHoacGoNguoiTham")
              : canAddOthers
                ? t("themNguoiVaoKenhChi")
                : t("banChuaOTrongKenh")}
          </DialogDescription>
        </DialogHeader>

        {/* Current members */}
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            {t("trongKenh", { length: members.length })}
          </p>
          <ul className="space-y-0.5">
            {members.map((m) => {
              const isSelf = m.user.id === currentUserId;
              return (
                <li key={m.user.id} className="flex items-center gap-2.5 rounded-lg px-3 py-1.5 hover:bg-slate-50">
                  {/* Avatar + tên → thẻ hồ sơ */}
                  <UserCardTrigger userId={m.user.id} name={m.user.name} className="min-w-0 flex-1 gap-2.5">
                    <Avatar userId={m.user.id} name={m.user.name} avatarUrl={m.user.avatarUrl} />
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-slate-800 hover:underline">
                      {m.user.name ?? t("khongTen")}
                      {isSelf && <span className="ml-1 text-[11px] font-normal text-slate-400">{t("ban")}</span>}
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
                      title={t("roiKenh")}
                      className="flex size-6 shrink-0 items-center justify-center rounded text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                    >
                      <LogOut className="size-3.5" />
                    </button>
                  ) : canRemoveOthers ? (
                    <button
                      type="button"
                      onClick={() => handleRemove(m.user.id)}
                      disabled={busy != null}
                      title={t("goKhoiKenh")}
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
            {canAddOthers ? t("themThanhVien") : t("thamGiaKenh")}
          </p>
          {canAddOthers && <div className="px-3 pb-1.5">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("timNguoi")}
                className="h-8 w-full rounded-md border border-slate-200 bg-slate-50/50 pl-8 pr-2.5 text-[13px] text-slate-700 outline-none transition-colors focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
          </div>}
          {addable.length === 0 ? (
            <p className="px-3 py-3 text-center text-[12px] text-slate-400">
              {search ? t("khongTimThayAi") : canAddOthers ? t("moiNguoiDaOTrong") : t("khongCoAiDeThem")}
            </p>
          ) : (
            <ul className="space-y-0.5">
              {addable.slice(0, 20).map((u) => (
                <li key={u.id} className="flex items-center gap-2.5 rounded-lg px-3 py-1.5 hover:bg-slate-50">
                  <Avatar userId={u.id} name={u.name} avatarUrl={u.avatarUrl} />
                  <span className="min-w-0 flex-1 truncate text-[13px] text-slate-700">{u.name ?? t("khongTen")}</span>
                  <button
                    type="button"
                    onClick={() => handleAdd(u.id)}
                    disabled={busy != null}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 transition-colors hover:bg-blue-100 disabled:opacity-40"
                  >
                    <UserPlus className="size-3" /> {u.id === currentUserId ? t("thamGia") : t("them")}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {canDelete && (
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
            <p className="text-[12px] text-slate-400">{t("xoaNhomCungToanBo")}</p>
            <button
              type="button"
              onClick={askDelete}
              disabled={busy != null}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-rose-200 px-2.5 py-1.5 text-[12px] font-semibold text-rose-600 transition-colors hover:bg-rose-50 disabled:opacity-40"
            >
              <Trash2 className="size-3.5" /> {t("xoaNhom")}
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
    <ConfirmDialog
      open={confirmDelete}
      variant="danger"
      title={t("xoaNhomB", { channelName })}
      description={t("toanBoTinNhanVa")}
      confirmLabel={t("xoaNhom")}
      cancelLabel={t("huy")}
      busy={deleting}
      busyLabel={t("dangXoa")}
      onConfirm={() => void handleDelete()}
      onCancel={cancelDelete}
    />
    </>
  );
}
