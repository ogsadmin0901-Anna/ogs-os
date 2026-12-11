"use client";

import { useState } from "react";
import { Hash, Lock, Pencil, Users } from "lucide-react";
import { UserAvatar } from "@/components/ui/user-avatar";
import { ChannelMembersDialog } from "@/components/chat/channel-members-dialog";
import { RenameChannelDialog } from "@/components/chat/rename-channel-dialog";
import { canRenameChannel } from "@/lib/chat-channel-rename-model";
import { getAvatarColor, getInitial } from "@/components/chat/chat-format";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { ChatProjectPicker } from "@/components/chat/chat-project-picker";
import type { ChannelProjectRef } from "@/lib/projects/project-chat-model";
import { ChannelInfoBar } from "@/components/chat/channel-info-bar";
import { useTranslations } from "next-intl";

export interface ChatHeaderChannel {
  /** Người tạo kênh — được đổi tên kênh (cùng người quản lý Chat). */
  createdById?: string | null;
  members: {
    user: { id: string; name: string | null; role: string; avatarUrl?: string | null; jobTitle?: string | null };
    createdAt: Date;
  }[];
  /** Dự án đang gắn (EXC-1561) — null = "Chưa gắn dự án". Không có trường (dữ liệu cũ) → không hiện ô dự án. */
  project?: ChannelProjectRef | null;
  /** Người xem chọn / đổi / bỏ được dự án (người tạo kênh, người quản lý Chat, ADMIN). */
  canManageProject?: boolean;
  /** OGS-37: loại kênh (company | project), Mục đích, Quy tắc lưu (ghi chú) và cờ sửa được hai ô này. */
  kind?: string | null;
  purpose?: string | null;
  retentionNote?: string | null;
  canEditInfo?: boolean;
}

interface ChatHeaderProps {
  channelId: string;
  channelName: string;
  channelDescription?: string;
  channelType: string;
  memberCount: number;
  channel?: ChatHeaderChannel;
  users: { id: string; name: string | null; avatarUrl?: string | null }[];
  currentUserId: string;
  /** chat.manage — thêm / gỡ thành viên mọi kênh. */
  canModerate?: boolean;
}

export function ChatHeader({ channelId, channelName, channelDescription, channelType, memberCount, channel, users, currentUserId, canModerate = false }: ChatHeaderProps) {
  const t = useTranslations("components.chat.chatHeader");
  const [membersOpen, setMembersOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const isDm = channelType === "DM";
  // Nút bút chì: người tạo kênh hoặc người quản lý Chat; không có cho tin nhắn riêng. Server (renameChannel) kiểm lại.
  const canRename = canRenameChannel({ type: channelType, createdById: channel?.createdById }, currentUserId, canModerate);
  const channelDisplayName = channelName;
  const dmPartner = isDm ? channel?.members.find((m) => m.user.id !== currentUserId)?.user : undefined;
  return (
    <>
      {/* Header — hai dòng kiểu Telegram/Linear: định danh (icon/avatar + tên + subtitle) · phải là stack avatar thành viên */}
      <div className="relative z-10 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 shadow-[0_1px_2px_0_rgba(15,23,42,0.06)] sm:px-5">
        {/* Trái: định danh kênh/người */}
        <div className="flex min-w-0 items-center gap-3">
          {isDm ? (
            <UserCardTrigger userId={dmPartner?.id} name={channelName} className="shrink-0">
              <UserAvatar
                name={channelName}
                avatarUrl={dmPartner?.avatarUrl}
                initials={getInitial(channelName)}
                className={`flex size-9 shrink-0 items-center justify-center rounded-full text-[13px] font-bold text-white ${getAvatarColor(channelName)}`}
                title={channelName ?? undefined}
              />
            </UserCardTrigger>
          ) : (
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-gradient-to-br from-slate-100 to-slate-50 text-slate-500 shadow-sm">
              {channelType === "PUBLIC" ? <Hash className="size-[18px]" /> : <Lock className="size-[18px]" />}
            </span>
          )}
          <div className="flex min-w-0 flex-col">
            <div className="flex min-w-0 items-center gap-1">
              <h3 className="truncate text-[15px] font-semibold leading-tight text-slate-900">
                {isDm ? (
                  <UserCardTrigger userId={dmPartner?.id} name={channelName} className="max-w-full rounded">
                    <span className="truncate hover:underline">{channelDisplayName}</span>
                  </UserCardTrigger>
                ) : (
                  channelDisplayName
                )}
              </h3>
              {canRename && (
                <button
                  type="button"
                  onClick={() => setRenameOpen(true)}
                  title={t("doiTenKenh")}
                  aria-label={t("doiTenKenh")}
                  className="flex size-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-200"
                >
                  <Pencil className="size-3.5" />
                </button>
              )}
            </div>
            <p className="flex min-w-0 items-center gap-1.5 truncate text-[12px] leading-tight text-slate-500">
              {/* DM: chức danh của người kia (không phải "2 thành viên") */}
              {isDm ? (
                <span className="truncate">{dmPartner?.jobTitle?.trim() || t("tinNhanRieng")}</span>
              ) : (
                <span className="shrink-0 tabular-nums">{t("thanhVien", { value: channel?.members.length ?? memberCount })}</span>
              )}
              {!isDm && channel?.project !== undefined && (
                <>
                  <span className="shrink-0 text-slate-300">·</span>
                  <ChatProjectPicker
                    key={`${channelId}:${channel.project?.id ?? ""}`}
                    channelId={channelId}
                    project={channel.project}
                    canManage={channel.canManageProject ?? false}
                  />
                </>
              )}
              {!isDm && channelDescription && (
                <>
                  <span className="shrink-0 text-slate-300">·</span>
                  <span className="truncate">{channelDescription}</span>
                </>
              )}
            </p>
          </div>
        </div>
        {/* Phải: thành viên — stack avatar (mở dialog) · DM chỉ đếm */}
        <div className="flex shrink-0 items-center">
          {isDm ? (
            <span className="flex items-center gap-1.5 px-2 text-[12px] font-medium text-slate-500">
              <Users className="size-4" />
              <span className="tabular-nums">{memberCount}</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setMembersOpen(true)}
              title={t("xemQuanLyThanhVien")}
              className="flex items-center rounded-lg px-1.5 py-1 transition-colors hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-200"
            >
              <div className="flex items-center -space-x-2">
                {(channel?.members ?? []).slice(0, 3).map((m, idx) => (
                  <UserAvatar
                    key={m.user.id}
                    name={m.user.name} avatarUrl={m.user.avatarUrl} initials={getInitial(m.user.name)}
                    title={m.user.name ?? undefined}
                    style={{ zIndex: 3 - idx }}
                    className={`flex size-7 shrink-0 items-center justify-center rounded-full border-2 border-white text-[10px] font-bold text-white ${getAvatarColor(m.user.name)}`}
                  />
                ))}
                {(channel?.members?.length ?? memberCount) > 3 && (
                  <span
                    style={{ zIndex: 0 }}
                    className="flex size-7 shrink-0 items-center justify-center rounded-full border-2 border-white bg-slate-200 text-[10px] font-bold tabular-nums text-slate-600"
                  >
                    +{(channel?.members?.length ?? memberCount) - 3}
                  </span>
                )}
              </div>
            </button>
          )}
        </div>
      </div>
      {!isDm && (
        <ChannelInfoBar
          channelId={channelId}
          purpose={channel?.purpose ?? null}
          retentionNote={channel?.retentionNote ?? null}
          canEdit={channel?.canEditInfo ?? false}
        />
      )}
      {!isDm && (
        <ChannelMembersDialog
          open={membersOpen}
          onOpenChange={setMembersOpen}
          channelId={channelId}
          channelName={channelName}
          members={channel?.members ?? []}
          channelType={channelType}
          users={users}
          currentUserId={currentUserId}
          canModerate={canModerate}
        />
      )}
      {canRename && (
        <RenameChannelDialog open={renameOpen} onOpenChange={setRenameOpen} channelId={channelId} channelName={channelName} />
      )}
    </>
  );
}
