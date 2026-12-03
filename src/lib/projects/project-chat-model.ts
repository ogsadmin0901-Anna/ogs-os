// Nhóm chat của dự án (EXC-1561): mỗi dự án tối đa 1 nhóm (ChatChannel.projectId UNIQUE), mỗi nhóm thuộc tối đa 1 dự án.
// Module thuần (không import db) — dùng cả server (actions/project-chat.ts, createProject) lẫn client (tab Chat, đầu kênh).

import { foldSearch } from "@/lib/projects/project-picker-model";

export const PROJECT_HAS_CHAT = "Dự án đã có nhóm chat";
export const CHANNEL_HAS_PROJECT = "Nhóm đã thuộc dự án khác";
export const NOT_A_GROUP = "Tin nhắn riêng không gắn được với dự án";
export const NO_CHANNEL_MANAGE = "Chỉ người tạo kênh hoặc người quản lý Chat mới chọn được dự án cho kênh này";

/** ChatChannel.name VarChar(100) — tên dự án dài tới 160 ký tự. */
export const CHANNEL_NAME_MAX = 100;

/** Tên nhóm tạo cho dự án = tên dự án (cắt còn 100 ký tự). Sau đó 2 tên độc lập. */
export function projectChatName(projectName: string): string {
  return projectName.trim().slice(0, CHANNEL_NAME_MAX).trim();
}

/** Thành viên ban đầu của nhóm dự án: người tạo + PIC (1 người nếu trùng; bỏ trống). */
export function projectChatMemberIds(...ids: readonly (string | null | undefined)[]): string[] {
  return [...new Set(ids.filter((id): id is string => !!id))];
}

/** Chọn / đổi / bỏ dự án ở đầu kênh: kênh nhóm (không DM) VÀ người tạo kênh hoặc người quản lý Chat (ADMIN luôn có chat.manage). */
export function canManageChannelProject(input: { type: string; createdById: string | null; me: string; moderator: boolean }): boolean {
  if (input.type === "DM") return false;
  return input.moderator || (input.createdById !== null && input.createdById === input.me);
}

export interface LinkableChannel {
  id: string;
  name: string;
  type: "PUBLIC" | "PRIVATE";
  memberCount: number;
}

/** Lọc kênh theo chữ tìm (không dấu, không phân biệt hoa thường). Chữ tìm trống → giữ nguyên. */
export function filterChannels<T extends { name: string }>(channels: readonly T[], query: string): T[] {
  const q = foldSearch(query);
  if (!q) return [...channels];
  return channels.filter((c) => foldSearch(c.name).includes(q));
}

/** Tab Chat của trang dự án. `channel.canOpen` = mở được kênh (công khai hoặc là thành viên). */
export interface ProjectChatInfo {
  canEdit: boolean;
  channel: { id: string; name: string; type: "PUBLIC" | "PRIVATE"; memberCount: number; canOpen: boolean } | null;
}

/** Dự án đang gắn với kênh (đầu kênh bên Chat). */
export interface ChannelProjectRef {
  id: string;
  name: string;
  spaceId: string;
}

export const projectChatHref = (spaceId: string, projectId: string) => `/spaces/${spaceId}/projects/${projectId}?tab=chat`;
