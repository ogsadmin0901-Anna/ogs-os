"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { parseInput } from "@/lib/validations/goal";
import { can } from "@/lib/rbac/can";
import { getSpaceAccess, isSystemAdmin } from "@/lib/authz";
import { DISCOVERY_SPACE_TYPE } from "@/lib/intake";
import { canEditProjectRow, canViewProjectId, loadProjectAccess, readableProjectWhere } from "@/lib/projects/project-access";
import { groupProjectsBySpace, type ProjectPickerGroup } from "@/lib/projects/project-picker-model";
import {
  CHANNEL_HAS_PROJECT,
  NO_CHANNEL_MANAGE,
  NOT_A_GROUP,
  PROJECT_HAS_CHAT,
  canManageChannelProject,
  projectChatMemberIds,
  projectChatName,
  type ChannelProjectRef,
  type LinkableChannel,
  type ProjectChatInfo,
} from "@/lib/projects/project-chat-model";

// Nhóm chat của dự án (EXC-1561). Liên kết = ChatChannel.projectId (UNIQUE, NULL được, xoá dự án → NULL).
// Quyền (spec mục 8):
//   - Tab Chat của trang dự án — tạo / gắn / gỡ nhóm: người SỬA được dự án (loadProjectAccess.canEdit, như canEditProject).
//     Gắn nhóm có sẵn: kênh nhóm (không DM), chưa thuộc dự án nào, người thao tác là thành viên (ADMIN: mọi kênh nhóm).
//   - Đầu kênh bên Chat — chọn / đổi / bỏ dự án: người quản lý được kênh (người tạo kênh, "chat.manage", ADMIN) VÀ sửa được dự án
//     đích; đổi / bỏ còn cần sửa được dự án đang gắn (không gỡ nhóm khỏi dự án mình không sửa được).
//   - Xem tên nhóm / dự án: ai xem được dự án (tab Chat) hoặc kênh (getChannel trả `project`).
// Hai người gắn cùng lúc → ràng buộc UNIQUE chốt (P2002) / ghi có điều kiện projectId đang trống.
// Không gửi tin hệ thống, không đổi tên nhóm theo dự án, không xoá kênh / tin nhắn.

const idSchema = z.string().trim().min(1).max(40);
const LINKABLE_MAX = 500;
const PICKER_PROJECTS_MAX = 2000;
const CHANGED_ELSEWHERE = "Kênh vừa được người khác đổi dự án — tải lại trang rồi thử lại";

const isUniqueViolation = (err: unknown): boolean => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

function changed(spaceId: string, projectId: string): void {
  revalidatePath(`/spaces/${spaceId}/projects/${projectId}`);
  revalidatePath("/chat", "layout");
}

async function loadEditableProject(session: AuthSession, projectId: string) {
  const ctx = await loadProjectAccess(session, projectId);
  if (!ctx.canEdit) throw new ActionError("Bạn không có quyền sửa dự án này");
  return ctx.project;
}

/** Tab Chat của trang dự án: nhóm đang gắn (nếu có) + cờ sửa. Xem được dự án là xem được tên nhóm. */
export async function getProjectChat(projectId: string): Promise<ProjectChatInfo> {
  const session = await requireAuth();
  const id = parseInput(idSchema, projectId);
  const { project, canEdit } = await loadProjectAccess(session, id);
  const channel = await db.chatChannel.findUnique({
    where: { projectId: project.id },
    select: {
      id: true,
      name: true,
      type: true,
      _count: { select: { members: true } },
      members: { where: { userId: session.user.id }, select: { id: true } },
    },
  });
  if (!channel || channel.type === "DM") return { canEdit, channel: null };
  return {
    canEdit,
    channel: {
      id: channel.id,
      name: channel.name ?? "Nhóm chat",
      type: channel.type,
      memberCount: channel._count.members,
      // Luật riêng tư hiện có (requireChannelAccess): PUBLIC ai cũng mở được, PRIVATE chỉ thành viên.
      canOpen: channel.type === "PUBLIC" || channel.members.length > 0,
    },
  };
}

/** Tạo nhóm riêng tư tên = tên dự án, thành viên = người thao tác + PIC, gắn vào dự án. Dự án đã có nhóm → từ chối. */
export async function createProjectChat(projectId: string): Promise<{ channelId: string }> {
  const session = await requireAuth();
  const id = parseInput(idSchema, projectId);
  const project = await loadEditableProject(session, id);
  const row = await db.spaceProject.findUnique({ where: { id: project.id }, select: { name: true, chatChannel: { select: { id: true } } } });
  if (!row) throw new ActionError("Dự án không tồn tại hoặc đã bị xoá");
  if (row.chatChannel) throw new ActionError(PROJECT_HAS_CHAT);
  try {
    const channel = await db.chatChannel.create({
      data: {
        name: projectChatName(row.name),
        type: "PRIVATE",
        createdById: session.user.id,
        projectId: project.id,
        members: { createMany: { data: projectChatMemberIds(session.user.id, project.ownerId).map((userId) => ({ userId })) } },
      },
      select: { id: true },
    });
    changed(project.spaceId, project.id);
    return { channelId: channel.id };
  } catch (err) {
    if (isUniqueViolation(err)) throw new ActionError(PROJECT_HAS_CHAT);
    throw err;
  }
}

/** Kênh nhóm gắn được vào dự án: không DM, chưa thuộc dự án nào, người thao tác là thành viên (ADMIN: mọi kênh nhóm). */
export async function listLinkableChannels(projectId: string): Promise<LinkableChannel[]> {
  const session = await requireAuth();
  const id = parseInput(idSchema, projectId);
  await loadEditableProject(session, id);
  const rows = await db.chatChannel.findMany({
    where: {
      type: { not: "DM" },
      projectId: null,
      ...(isSystemAdmin(session) ? {} : { members: { some: { userId: session.user.id } } }),
    },
    select: { id: true, name: true, type: true, _count: { select: { members: true } } },
    orderBy: { updatedAt: "desc" },
    take: LINKABLE_MAX,
  });
  return rows.flatMap((r) =>
    r.type === "DM" ? [] : [{ id: r.id, name: r.name ?? "Nhóm chat", type: r.type, memberCount: r._count.members }],
  );
}

const linkSchema = z.strictObject({ projectId: idSchema, channelId: idSchema });

/** Gắn kênh nhóm có sẵn vào dự án (tab Chat). Dự án đã có nhóm / kênh đã thuộc dự án khác → từ chối. */
export async function linkProjectChat(input: { projectId: string; channelId: string }): Promise<void> {
  const session = await requireAuth();
  const data = parseInput(linkSchema, input);
  const project = await loadEditableProject(session, data.projectId);
  const channel = await db.chatChannel.findUnique({
    where: { id: data.channelId },
    select: { id: true, type: true, projectId: true, members: { where: { userId: session.user.id }, select: { id: true } } },
  });
  if (!channel) throw new ActionError("Nhóm chat không tồn tại hoặc đã bị xoá");
  if (channel.type === "DM") throw new ActionError(NOT_A_GROUP);
  if (!isSystemAdmin(session) && channel.members.length === 0) throw new ActionError("Bạn chỉ gắn được nhóm mà mình là thành viên");
  if (channel.projectId === project.id) return;
  if (channel.projectId) throw new ActionError(CHANNEL_HAS_PROJECT);
  if (await db.chatChannel.findUnique({ where: { projectId: project.id }, select: { id: true } })) throw new ActionError(PROJECT_HAS_CHAT);
  try {
    // Ghi có điều kiện "chưa thuộc dự án nào": người khác vừa gắn kênh này → 0 dòng.
    const res = await db.chatChannel.updateMany({ where: { id: channel.id, projectId: null }, data: { projectId: project.id } });
    if (res.count === 0) throw new ActionError(CHANNEL_HAS_PROJECT);
  } catch (err) {
    if (isUniqueViolation(err)) throw new ActionError(PROJECT_HAS_CHAT);
    throw err;
  }
  changed(project.spaceId, project.id);
}

/** Gỡ nhóm khỏi dự án (tab Chat) — chỉ bỏ liên kết, nhóm và tin nhắn giữ nguyên. */
export async function unlinkProjectChat(projectId: string): Promise<void> {
  const session = await requireAuth();
  const id = parseInput(idSchema, projectId);
  const project = await loadEditableProject(session, id);
  await db.chatChannel.updateMany({ where: { projectId: project.id }, data: { projectId: null } });
  changed(project.spaceId, project.id);
}

// ---------- Đầu kênh bên Chat ----------

async function loadManagedChannel(session: AuthSession, channelId: string) {
  const channel = await db.chatChannel.findUnique({
    where: { id: channelId },
    select: { id: true, type: true, createdById: true, projectId: true },
  });
  if (!channel) throw new ActionError("Channel not found");
  if (channel.type === "DM") throw new ActionError(NOT_A_GROUP);
  const moderator = await can(session.user.id, "chat.manage");
  if (!canManageChannelProject({ type: channel.type, createdById: channel.createdById, me: session.user.id, moderator })) {
    throw new ActionError(NO_CHANNEL_MANAGE);
  }
  return channel;
}

/**
 * Dự án chọn được ở đầu kênh: dự án (space có mục Dự án) người gọi SỬA được mà chưa có nhóm, nhóm theo space. Chỉ người quản lý
 * được kênh mới gọi được (như setChannelProject).
 */
export async function listChannelProjectOptions(channelId: string): Promise<ProjectPickerGroup[]> {
  const session = await requireAuth();
  const id = parseInput(idSchema, channelId);
  await loadManagedChannel(session, id);
  const rows = await db.spaceProject.findMany({
    // Chỉ dự án người gọi xem được (EXC-1788 — dự án Riêng tư không có tên thì không hiện).
    where: { AND: [await readableProjectWhere(session), { space: { type: DISCOVERY_SPACE_TYPE }, chatChannel: { is: null } }] },
    select: {
      id: true,
      name: true,
      ownerId: true,
      createdById: true,
      // Người tham gia cũng sửa được dự án (canEditProjectRow) — chỉ cần dòng của chính người gọi.
      members: { where: { userId: session.user.id }, select: { userId: true }, take: 1 },
      space: { select: { id: true, name: true, key: true } },
    },
    orderBy: { createdAt: "desc" },
    take: PICKER_PROJECTS_MAX,
  });
  const spaceIds = [...new Set(rows.map((r) => r.space.id))];
  const accessBySpace = new Map(
    await Promise.all(
      spaceIds.map(async (spaceId) => [spaceId, await getSpaceAccess(session, spaceId).catch(() => null)] as const),
    ),
  );
  const editable = (
    await Promise.all(
      rows.map(async (r) => {
        const access = accessBySpace.get(r.space.id);
        return access != null && (await canEditProjectRow(session, access, r)) ? [r] : [];
      }),
    )
  ).flat();
  return groupProjectsBySpace(editable);
}

/** Dự án đang gắn với kênh — đổi / bỏ cần sửa được nó (câu báo nói rõ là dự án ĐANG gắn, không phải dự án vừa chọn). */
async function loadCurrentProject(session: AuthSession, projectId: string) {
  const ctx = await loadProjectAccess(session, projectId).catch((err: unknown) => {
    if (err instanceof ActionError) return null;
    throw err;
  });
  if (!ctx?.canEdit) throw new ActionError("Bạn không sửa được dự án đang gắn với nhóm này nên không đổi hay bỏ được");
  return ctx.project;
}

const setProjectSchema = z.strictObject({ channelId: idSchema, projectId: idSchema.nullable() });

/** Chọn / đổi / bỏ (projectId = null) dự án của kênh nhóm ở đầu kênh. Trả dự án đang gắn sau khi lưu. */
export async function setChannelProject(input: { channelId: string; projectId: string | null }): Promise<ChannelProjectRef | null> {
  const session = await requireAuth();
  const data = parseInput(setProjectSchema, input);
  const channel = await loadManagedChannel(session, data.channelId);
  if (channel.projectId === data.projectId) {
    if (!data.projectId || !(await canViewProjectId(session, data.projectId))) return null;
    return db.spaceProject.findUnique({ where: { id: data.projectId }, select: { id: true, name: true, spaceId: true } });
  }
  // Đổi / bỏ: phải sửa được dự án đang gắn (không gỡ nhóm khỏi dự án của người khác).
  const old = channel.projectId ? await loadCurrentProject(session, channel.projectId) : null;
  const next = data.projectId ? await loadEditableProject(session, data.projectId) : null;
  if (next && (await db.chatChannel.findUnique({ where: { projectId: next.id }, select: { id: true } }))) {
    throw new ActionError(PROJECT_HAS_CHAT);
  }
  try {
    // Ghi có điều kiện dự án cũ chưa đổi: người khác vừa đổi → 0 dòng.
    const res = await db.chatChannel.updateMany({
      where: { id: channel.id, projectId: channel.projectId },
      data: { projectId: next?.id ?? null },
    });
    if (res.count === 0) throw new ActionError(CHANGED_ELSEWHERE);
  } catch (err) {
    if (isUniqueViolation(err)) throw new ActionError(PROJECT_HAS_CHAT);
    throw err;
  }
  if (old) changed(old.spaceId, old.id);
  if (next) changed(next.spaceId, next.id);
  revalidatePath(`/chat/${channel.id}`);
  if (!next) return null;
  return db.spaceProject.findUnique({ where: { id: next.id }, select: { id: true, name: true, spaceId: true } });
}
