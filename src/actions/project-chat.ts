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
import { PROJECT_SPACE_TYPES } from "@/lib/space-types";
import { canEditProjectRow, canViewProjectId, loadProjectAccess, readableProjectWhere } from "@/lib/projects/project-access";
import { groupProjectsBySpace, type ProjectPickerGroup } from "@/lib/projects/project-picker-model";
import {
  CHANNEL_NAME_MAX,
  CHANNEL_HAS_PROJECT,
  NO_CHANNEL_MANAGE,
  NOT_A_GROUP,
  PROJECT_HAS_CHAT,
  canManageChannelProject,
  projectChannelMemberIds,
  projectChatName,
  type ChannelProjectRef,
  type LinkableChannel,
  type ProjectChatInfo,
  type ProjectChatSuggestion,
} from "@/lib/projects/project-chat-model";
import { PROJECT_MEMBERS_MAX } from "@/lib/projects/project-visibility";
import { PURPOSE_MAX, RETENTION_NOTE_MAX, channelNoteError, cleanNote } from "@/lib/chat/chat-channel-model";
import {
  EXTERNAL_LABEL_MAX,
  EXTERNAL_LINKS_MAX,
  EXTERNAL_URL_MAX,
  toExternalPlatform,
  validateExternalLink,
  type ProjectExternalLink,
} from "@/lib/chat/external-channel-model";
import { getChatT } from "@/lib/chat/chat-locale-server";

// Nhóm chat của dự án (EXC-1561). Liên kết = ChatChannel.projectId (UNIQUE, NULL được, xoá dự án → NULL).
// Quyền (spec mục 8):
//   - Tab Chat của trang dự án — tạo / gắn / gỡ nhóm: người SỬA được dự án (loadProjectAccess.canEdit, như canEditProject).
//     Gắn nhóm có sẵn: kênh nhóm (không DM), chưa thuộc dự án nào, người thao tác là thành viên (ADMIN: mọi kênh nhóm).
//   - Đầu kênh bên Chat — chọn / đổi / bỏ dự án: người quản lý được kênh (người tạo kênh, "chat.manage", ADMIN) VÀ sửa được dự án
//     đích; đổi / bỏ còn cần sửa được dự án đang gắn (không gỡ nhóm khỏi dự án mình không sửa được).
//   - Xem tên nhóm / dự án: ai xem được dự án (tab Chat) hoặc kênh (getChannel trả `project`).
// Hai người gắn cùng lúc → ràng buộc UNIQUE chốt (P2002) / ghi có điều kiện projectId đang trống.
// Không gửi tin hệ thống, không đổi tên nhóm theo dự án, không xoá kênh / tin nhắn.
// OGS-37: kênh gắn dự án = kênh dự án (kind "project", luôn Riêng tư); gỡ ra = kênh công ty. Kênh ngoài (Zalo, Slack…): xem = người xem
// được dự án, thêm / sửa / xoá = người sửa được dự án. Không kết nối API kênh ngoài, không gửi tin ra ngoài.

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
  if (!ctx.canEdit) throw new ActionError((await getChatT())("errors.noEditProject"));
  return ctx.project;
}

/** Tab Chat của trang dự án: nhóm đang gắn (nếu có) + link kênh ngoài + cờ sửa. Xem được dự án là xem được tên nhóm và link ngoài. */
export async function getProjectChat(projectId: string): Promise<ProjectChatInfo> {
  const session = await requireAuth();
  const id = parseInput(idSchema, projectId);
  const { project, canEdit } = await loadProjectAccess(session, id);
  const [channel, links] = await Promise.all([
    db.chatChannel.findUnique({
      where: { projectId: project.id },
      select: { id: true, name: true, type: true, purpose: true, retentionNote: true, _count: { select: { members: true } } },
    }),
    db.projectExternalChannel.findMany({
      where: { projectId: project.id },
      select: { id: true, label: true, url: true, platform: true },
      orderBy: { createdAt: "asc" },
      take: EXTERNAL_LINKS_MAX,
    }),
  ]);
  const externalLinks = links.map((l) => ({ ...l, platform: toExternalPlatform(l.platform) }));
  if (!channel || channel.type === "DM") return { canEdit, channel: null, externalLinks };
  return {
    canEdit,
    channel: {
      id: channel.id,
      name: channel.name ?? "Nhóm chat",
      type: channel.type,
      memberCount: channel._count.members,
      // OGS-37: kênh dự án — người xem được dự án mở được kênh (lib/chat-access.ts).
      canOpen: true,
      purpose: channel.purpose,
      retentionNote: channel.retentionNote,
    },
    externalLinks,
  };
}

/**
 * Người gợi ý cho kênh dự án mới (OGS-37 mục 4): người tham gia + PIC (người thật đang mở), người tạo đứng đầu. Chỉ người sửa được dự án.
 */
export async function getProjectChatSuggestions(projectId: string): Promise<ProjectChatSuggestion[]> {
  const session = await requireAuth();
  const id = parseInput(idSchema, projectId);
  const project = await loadEditableProject(session, id);
  return projectSuggestions(session.user.id, project.id, project.ownerId);
}

async function projectSuggestions(me: string, projectId: string, ownerId: string | null): Promise<ProjectChatSuggestion[]> {
  const members = await db.spaceProjectMember.findMany({
    where: { projectId, user: { locked: false } },
    select: { user: { select: { id: true, name: true, avatarUrl: true } } },
    orderBy: { createdAt: "asc" },
  });
  const people = members.map((m) => m.user);
  if (ownerId && !people.some((p) => p.id === ownerId)) {
    const owner = await db.user.findFirst({ where: { id: ownerId, locked: false }, select: { id: true, name: true, avatarUrl: true } });
    if (owner) people.unshift(owner);
  }
  const rows = people.map((p) => ({ id: p.id, name: p.name ?? "", avatarUrl: p.avatarUrl ?? null, isOwner: p.id === ownerId, isMe: p.id === me }));
  // Người tạo trước, rồi PIC, rồi người tham gia theo thứ tự thêm vào dự án.
  return [...rows.filter((r) => r.isMe), ...rows.filter((r) => !r.isMe && r.isOwner), ...rows.filter((r) => !r.isMe && !r.isOwner)];
}

const createProjectChatSchema = z.strictObject({
  projectId: idSchema,
  name: z.string().max(CHANNEL_NAME_MAX * 2).nullish(),
  purpose: z.string().max(PURPOSE_MAX * 2).nullish(),
  retentionNote: z.string().max(RETENTION_NOTE_MAX * 2).nullish(),
  /** Người được chọn (trong danh sách gợi ý). Không gửi → mọi người gợi ý (như tick sẵn). */
  memberIds: z.array(idSchema).max(PROJECT_MEMBERS_MAX + 1).optional(),
});

/**
 * Tạo kênh dự án (OGS-37): loại Dự án, Riêng tư, tên (mặc định tên dự án), mục đích, quy tắc lưu, thành viên = người tạo + người được
 * chọn trong gợi ý (người tham gia + PIC). Dự án đã có nhóm → từ chối (mỗi dự án 1 nhóm).
 */
export async function createProjectChat(input: string | z.input<typeof createProjectChatSchema>): Promise<{ channelId: string }> {
  const session = await requireAuth();
  const t = await getChatT();
  const data = parseInput(createProjectChatSchema, typeof input === "string" ? { projectId: input } : input);
  const project = await loadEditableProject(session, data.projectId);
  const row = await db.spaceProject.findUnique({ where: { id: project.id }, select: { name: true, chatChannel: { select: { id: true } } } });
  if (!row) throw new ActionError("Dự án không tồn tại hoặc đã bị xoá");
  if (row.chatChannel) throw new ActionError(PROJECT_HAS_CHAT);
  const name = (data.name ?? "").trim() || projectChatName(row.name);
  if (name.length > CHANNEL_NAME_MAX) throw new ActionError(t("errors.nameTooLong"));
  const noteError = channelNoteError(data.purpose, data.retentionNote);
  if (noteError) throw new ActionError(t(`errors.${noteError}`));
  const suggestionIds = (await projectSuggestions(session.user.id, project.id, project.ownerId)).map((p) => p.id);
  const { ids, rejected } = projectChannelMemberIds(session.user.id, suggestionIds, data.memberIds ?? suggestionIds);
  if (rejected.length > 0) throw new ActionError(t("errors.memberNotInProject"));
  try {
    const channel = await db.chatChannel.create({
      data: {
        name,
        type: "PRIVATE",
        kind: "project",
        purpose: cleanNote(data.purpose),
        retentionNote: cleanNote(data.retentionNote),
        createdById: session.user.id,
        projectId: project.id,
        members: { createMany: { data: ids.map((userId) => ({ userId })) } },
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
    // OGS-37: gắn vào dự án = thành kênh dự án Riêng tư (thành viên cũ giữ nguyên, vẫn vào được).
    const res = await db.chatChannel.updateMany({
      where: { id: channel.id, projectId: null },
      data: { projectId: project.id, kind: "project", type: "PRIVATE", projectName: null },
    });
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
  // Gỡ khỏi dự án → kênh công ty (vẫn Riêng tư, thành viên giữ nguyên).
  await db.chatChannel.updateMany({ where: { projectId: project.id }, data: { projectId: null, kind: "company" } });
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
    where: { AND: [await readableProjectWhere(session), { space: { type: { in: [...PROJECT_SPACE_TYPES] } }, chatChannel: { is: null } }] },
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
    // OGS-37: có dự án → kênh dự án Riêng tư; bỏ dự án → kênh công ty (giữ Riêng tư). Thành viên giữ nguyên.
    const res = await db.chatChannel.updateMany({
      where: { id: channel.id, projectId: channel.projectId },
      data: next
        ? { projectId: next.id, kind: "project", type: "PRIVATE", projectName: null }
        : { projectId: null, kind: "company" },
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

// ---------- Kênh ngoài của dự án (OGS-37) ----------

const externalLinkSchema = z.strictObject({
  label: z.string().max(EXTERNAL_LABEL_MAX * 2),
  url: z.string().max(EXTERNAL_URL_MAX * 2),
  platform: z.string().max(20).nullish(),
});

async function checkedLink(input: z.infer<typeof externalLinkSchema>) {
  const result = validateExternalLink(input);
  if (!result.ok) throw new ActionError((await getChatT())(`errors.${result.error}`));
  return result.value;
}

/** Thêm link kênh ngoài vào dự án. Link không phải http / https → báo lỗi, không lưu. */
export async function addProjectExternalChannel(input: {
  projectId: string;
  label: string;
  url: string;
  platform?: string | null;
}): Promise<ProjectExternalLink> {
  const session = await requireAuth();
  const data = parseInput(externalLinkSchema.extend({ projectId: idSchema }), input);
  const project = await loadEditableProject(session, data.projectId);
  const value = await checkedLink(data);
  if ((await db.projectExternalChannel.count({ where: { projectId: project.id } })) >= EXTERNAL_LINKS_MAX) {
    throw new ActionError((await getChatT())("errors.linksMax", { max: EXTERNAL_LINKS_MAX }));
  }
  const row = await db.projectExternalChannel.create({
    data: { projectId: project.id, ...value, createdById: session.user.id },
    select: { id: true, label: true, url: true, platform: true },
  });
  revalidatePath(`/spaces/${project.spaceId}/projects/${project.id}`);
  return { ...row, platform: toExternalPlatform(row.platform) };
}

/** Link kênh ngoài + dự án của nó — người gọi phải sửa được dự án. Không có / không sửa được → báo. */
async function loadEditableLink(session: AuthSession, linkId: string) {
  const link = await db.projectExternalChannel.findUnique({ where: { id: linkId }, select: { id: true, projectId: true } });
  if (!link) throw new ActionError((await getChatT())("errors.linkNotFound"));
  const project = await loadEditableProject(session, link.projectId);
  return { link, project };
}

/** Sửa tên / link / nền tảng của 1 link kênh ngoài. */
export async function updateProjectExternalChannel(input: {
  id: string;
  label: string;
  url: string;
  platform?: string | null;
}): Promise<ProjectExternalLink> {
  const session = await requireAuth();
  const data = parseInput(externalLinkSchema.extend({ id: idSchema }), input);
  const { link, project } = await loadEditableLink(session, data.id);
  const value = await checkedLink(data);
  const row = await db.projectExternalChannel.update({
    where: { id: link.id },
    data: value,
    select: { id: true, label: true, url: true, platform: true },
  });
  revalidatePath(`/spaces/${project.spaceId}/projects/${project.id}`);
  return { ...row, platform: toExternalPlatform(row.platform) };
}

/** Xoá 1 link kênh ngoài khỏi dự án (nhóm bên ngoài không bị ảnh hưởng). */
export async function removeProjectExternalChannel(id: string): Promise<void> {
  const session = await requireAuth();
  const linkId = parseInput(idSchema, id);
  const { link, project } = await loadEditableLink(session, linkId);
  await db.projectExternalChannel.deleteMany({ where: { id: link.id } });
  revalidatePath(`/spaces/${project.spaceId}/projects/${project.id}`);
}
