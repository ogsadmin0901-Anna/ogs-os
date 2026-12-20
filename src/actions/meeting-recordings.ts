"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { assertSpaceAccess, canAccessSpace } from "@/lib/authz";
import { parseInput } from "@/lib/validations/goal";
import { localizeServerError } from "@/i18n/server-errors.server";
import { requireCalendarAccess, visibleWorkItemIds, type CalendarAccess, type SecuredWorkItem } from "@/lib/time-block-access";
import { BLOCK_NOT_FOUND, loadViewableBlock } from "@/lib/calendar-discussion-queries";
import { chainLinks, ITEM_CHAIN_SELECT } from "@/lib/corp-memory/import";
import { envValue } from "@/lib/meeting-minutes/services";
import { externalGuestEmails, parseInternalDomains } from "@/lib/meeting-minutes/guests-model";
import { memoryFileHref } from "@/lib/meeting-minutes/memory-target-model";
import { canRecordMeeting, type MeetingPanel, type MeetingPanelRecording } from "@/lib/meeting-minutes/panel-model";
import { MAX_RECORDING_SEC, retryStep, STALE_RECORDING_MS } from "@/lib/meeting-minutes/status-model";
import { runMeetingPipeline } from "@/lib/meeting-minutes/pipeline";
import { sonioxTranscriber } from "@/lib/meeting-minutes/soniox";
import { claudeMinutesAi } from "@/lib/meeting-minutes/claude";
import { prismaPipelineStore, presignAudioUpload, verifyAudioUpload, type AudioUploadTicket } from "@/lib/meeting-minutes/store";

// Ghi biên bản họp (OGS-165) — khối "Biên bản họp" trong chi tiết sự kiện Lịch (components/spaces/calendar/meeting-minutes-section.tsx).
// Server action = endpoint POST public → mọi hàm tự validate + kiểm quyền:
//  - Xem khối: người xem thấy sự kiện (loadViewableBlock) + thấy việc gắn kèm (không phải "Bận"); sự kiện không thuộc space → null.
//  - Ghi / Dừng / Huỷ / Xử lý lại: người tạo sự kiện, chủ lịch hoặc người tham gia (ngoài ra bị từ chối bằng ActionError).
//    Tải file + Dừng: chỉ người đã bấm Ghi (máy đang ghi).
//  - Bật / tắt "Bắt buộc ghi biên bản AI": quản trị space ("space.manage", src/lib/authz.ts).
// Mỗi sự kiện tối đa 1 lần ghi RECORDING (khoá hàng sự kiện FOR UPDATE rồi mới tạo). Sau khi tải xong: after() chạy pipeline nền
// (src/lib/meeting-minutes/pipeline.ts) — Soniox chép lời → Claude viết biên bản → Bộ nhớ.

const NOT_PARTICIPANT = "Chỉ người tạo hoặc người tham gia sự kiện mới ghi âm được cuộc họp";
const NOT_IN_SPACE = "Sự kiện không thuộc space nào — không ghi biên bản được";
const ALREADY_RECORDING = "Cuộc họp này đang được ghi âm ở máy khác";
const RECORDING_GONE = "Lần ghi âm không còn — tải lại trang";
const NOT_RECORDER = "Chỉ máy đang ghi âm mới dừng / tải file lên được";
const NOT_RECORDING = "Lần ghi âm đã dừng hoặc đã huỷ — tải lại trang";
const CANNOT_RETRY = "Lần ghi này không cần xử lý lại";

const idSchema = z.string("Dữ liệu không hợp lệ").min(1, "Dữ liệu không hợp lệ").max(40, "Dữ liệu không hợp lệ");

const BLOCK_SELECT = {
  id: true,
  spaceId: true,
  userId: true,
  createdById: true,
  meetUrl: true,
  startAt: true,
  endAt: true,
  workItemId: true,
  workItem: { select: { id: true, securityLevelId: true } },
  subtask: { select: { workItemId: true, workItem: { select: { id: true, securityLevelId: true } } } },
  space: { select: { requireMeetingMinutes: true } },
  user: { select: { contactEmail: true, googleAccount: { select: { email: true } } } },
  attendees: { select: { userId: true, user: { select: { contactEmail: true, googleAccount: { select: { email: true } } } } } },
} satisfies Prisma.TimeBlockSelect;

type MeetingBlockRow = Prisma.TimeBlockGetPayload<{ select: typeof BLOCK_SELECT }>;

const isParticipant = (row: Pick<MeetingBlockRow, "userId" | "createdById" | "attendees">, userId: string): boolean =>
  canRecordMeeting(row, userId);

function linkedItems(row: MeetingBlockRow): SecuredWorkItem[] {
  const items: SecuredWorkItem[] = row.workItem ? [row.workItem] : [];
  const parent = row.subtask?.workItem;
  return parent && parent.id !== row.workItem?.id ? [...items, parent] : items;
}

/** Sự kiện người xem thấy được (kể cả việc gắn kèm — không phải "Bận"). Không → BLOCK_NOT_FOUND. */
async function loadMeetingBlock(access: CalendarAccess, blockId: unknown): Promise<MeetingBlockRow> {
  const id = parseInput(idSchema, blockId);
  await loadViewableBlock(access, id);
  const row = await db.timeBlock.findUnique({ where: { id }, select: BLOCK_SELECT });
  if (!row) throw new ActionError(BLOCK_NOT_FOUND);
  const items = linkedItems(row);
  if (items.length > 0) {
    const visible = await visibleWorkItemIds(items, access.actorId);
    if (!items.every((item) => visible.has(item.id))) throw new ActionError(BLOCK_NOT_FOUND);
  }
  return row;
}

const emailOf = (user: { contactEmail: string | null; googleAccount: { email: string } | null }) => user.googleAccount?.email ?? user.contactEmail;

/** Huỷ lần ghi RECORDING bỏ dở (tab đóng giữa chừng — quá 3,5 giờ) của sự kiện. */
async function cancelStaleRecordings(client: Prisma.TransactionClient | typeof db, blockId: string): Promise<void> {
  await client.meetingRecording.updateMany({
    where: { timeBlockId: blockId, status: "RECORDING", createdAt: { lt: new Date(Date.now() - STALE_RECORDING_MS) } },
    data: { status: "CANCELED" },
  });
}

const RECORDING_SELECT = {
  id: true,
  status: true,
  error: true,
  createdAt: true,
  updatedAt: true,
  startedById: true,
  durationSec: true,
  audioKey: true,
  transcript: true,
  memoryFileId: true,
  timeBlockId: true,
  startedBy: { select: { name: true } },
} satisfies Prisma.MeetingRecordingSelect;

async function panelFor(access: CalendarAccess, row: MeetingBlockRow): Promise<MeetingPanel | null> {
  if (!row.spaceId) return null;
  await cancelStaleRecordings(db, row.id);
  const [latest, hasRecording] = await Promise.all([
    db.meetingRecording.findFirst({ where: { timeBlockId: row.id }, orderBy: { createdAt: "desc" }, select: RECORDING_SELECT }),
    db.meetingRecording.count({ where: { timeBlockId: row.id, status: { not: "CANCELED" } } }),
  ]);
  const canRecord = isParticipant(row, access.actorId);
  let panelRecording: MeetingPanelRecording | null = null;
  if (latest) {
    const file =
      latest.status === "DONE" && latest.memoryFileId
        ? await db.memoryFile.findUnique({ where: { id: latest.memoryFileId }, select: { id: true, folderId: true } })
        : null;
    const now = new Date();
    panelRecording = {
      id: latest.id,
      status: latest.status,
      error: latest.status === "FAILED" ? await localizeServerError(latest.error) : null,
      startedAt: latest.createdAt.toISOString(),
      startedByName: latest.startedBy.name,
      startedByMe: latest.startedById === access.actorId,
      durationSec: latest.durationSec,
      minutesHref: file ? memoryFileHref(file) : null,
      canRetry: canRecord && retryStep(latest, now) !== null,
    };
  }
  const domains = parseInternalDomains(envValue("MEETING_INTERNAL_EMAIL_DOMAINS"));
  return {
    blockId: row.id,
    canRecord,
    required: row.space?.requireMeetingMinutes === true && Boolean(row.meetUrl),
    externalGuests: externalGuestEmails([emailOf(row.user), ...row.attendees.map((a) => emailOf(a.user))], domains),
    latest: panelRecording,
    hasRecording: hasRecording > 0,
  };
}

/** Khối "Biên bản họp" của sự kiện; sự kiện không thuộc space → null (không hiện khối). */
export async function getMeetingPanel(blockId: string): Promise<MeetingPanel | null> {
  const access = await requireCalendarAccess();
  return panelFor(access, await loadMeetingBlock(access, blockId));
}

/** Dự án của việc gắn với sự kiện (việc / việc cha của subtask → Epic → dự án). */
async function blockProjectId(row: MeetingBlockRow): Promise<string | null> {
  const itemId = row.workItemId ?? row.subtask?.workItemId ?? null;
  if (!itemId) return null;
  const item = await db.workItem.findUnique({ where: { id: itemId }, select: ITEM_CHAIN_SELECT });
  const projectId = item ? chainLinks(item).projectId : null;
  if (!projectId) return null;
  return (await db.spaceProject.count({ where: { id: projectId } })) > 0 ? projectId : null;
}

/** Bấm "Ghi âm cuộc họp": tạo lần ghi RECORDING (tối đa 1 / sự kiện). Trình duyệt bắt đầu ghi sau khi nhận id. */
export async function startMeetingRecording(blockId: string): Promise<{ recordingId: string; maxSec: number; panel: MeetingPanel | null }> {
  const access = await requireCalendarAccess();
  const row = await loadMeetingBlock(access, blockId);
  if (!row.spaceId) throw new ActionError(NOT_IN_SPACE);
  if (!isParticipant(row, access.actorId)) throw new ActionError(NOT_PARTICIPANT);
  const spaceId = row.spaceId;
  const projectId = await blockProjectId(row);
  const recordingId = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "time_block" WHERE id = ${row.id} FOR UPDATE`;
    await cancelStaleRecordings(tx, row.id);
    const active = await tx.meetingRecording.count({ where: { timeBlockId: row.id, status: "RECORDING" } });
    if (active > 0) throw new ActionError(ALREADY_RECORDING);
    const created = await tx.meetingRecording.create({
      data: { timeBlockId: row.id, spaceId, projectId, startedById: access.actorId, status: "RECORDING" },
      select: { id: true },
    });
    return created.id;
  });
  return { recordingId, maxSec: MAX_RECORDING_SEC, panel: await panelFor(access, row) };
}

/** Lần ghi + sự kiện của nó, người gọi phải là người tạo / tham gia sự kiện. */
async function loadOwnRecording(access: CalendarAccess, recordingId: unknown) {
  const id = parseInput(idSchema, recordingId);
  const rec = await db.meetingRecording.findUnique({ where: { id }, select: RECORDING_SELECT });
  if (!rec) throw new ActionError(RECORDING_GONE);
  const row = await loadMeetingBlock(access, rec.timeBlockId);
  if (!isParticipant(row, access.actorId)) throw new ActionError(NOT_PARTICIPANT);
  return { rec, row };
}

const uploadSchema = z.object({
  mimeType: z.string("Dữ liệu không hợp lệ").max(100, "Dữ liệu không hợp lệ"),
  size: z.number("Dữ liệu không hợp lệ").int("Dữ liệu không hợp lệ").positive("Dữ liệu không hợp lệ"),
});

/** Dừng → xin link tải file ghi âm thẳng lên R2 (chỉ máy đang ghi). */
export async function requestMeetingUpload(recordingId: string, input: { mimeType: string; size: number }): Promise<AudioUploadTicket> {
  const access = await requireCalendarAccess();
  const { rec } = await loadOwnRecording(access, recordingId);
  const data = parseInput(uploadSchema, input);
  if (rec.startedById !== access.actorId) throw new ActionError(NOT_RECORDER);
  if (rec.status !== "RECORDING") throw new ActionError(NOT_RECORDING);
  return presignAudioUpload(rec.id, access.actorId, data.mimeType, data.size);
}

const finishSchema = z.object({
  key: z.string("Dữ liệu không hợp lệ").max(300, "Dữ liệu không hợp lệ"),
  durationSec: z.number("Dữ liệu không hợp lệ").min(0, "Dữ liệu không hợp lệ").nullish(),
});

function pipelineDeps() {
  return { store: prismaPipelineStore, transcriber: sonioxTranscriber(), ai: claudeMinutesAi() };
}

/** Xử lý nền sau khi trả lời (after): lỗi đã ghi vào lần ghi (FAILED) — ở đây chỉ chặn lỗi lọt ra ngoài. */
function processInBackground(recordingId: string): void {
  after(async () => {
    try {
      await runMeetingPipeline(recordingId, pipelineDeps());
    } catch (err) {
      console.error("[meeting-minutes] xử lý nền lỗi:", recordingId, err);
    }
  });
}

/** File đã tải lên R2 → UPLOADED, rồi chép lời + viết biên bản ở nền. */
export async function finishMeetingRecording(recordingId: string, input: { key: string; durationSec?: number | null }): Promise<MeetingPanel | null> {
  const access = await requireCalendarAccess();
  const { rec, row } = await loadOwnRecording(access, recordingId);
  const data = parseInput(finishSchema, input);
  if (rec.startedById !== access.actorId) throw new ActionError(NOT_RECORDER);
  if (rec.status !== "RECORDING") throw new ActionError(NOT_RECORDING);
  const key = await verifyAudioUpload(rec.id, access.actorId, data.key);
  const durationSec = data.durationSec == null ? null : Math.min(MAX_RECORDING_SEC, Math.round(data.durationSec));
  const moved = await db.meetingRecording.updateMany({
    where: { id: rec.id, status: "RECORDING" },
    data: { status: "UPLOADED", audioKey: key, durationSec, error: null },
  });
  if (moved.count !== 1) throw new ActionError(NOT_RECORDING);
  processInBackground(rec.id);
  return panelFor(access, row);
}

/** Huỷ lần ghi đang RECORDING (không tải file, không ghi biên bản). */
export async function cancelMeetingRecording(recordingId: string): Promise<MeetingPanel | null> {
  const access = await requireCalendarAccess();
  const { rec, row } = await loadOwnRecording(access, recordingId);
  if (rec.status !== "RECORDING") throw new ActionError(NOT_RECORDING);
  await db.meetingRecording.updateMany({ where: { id: rec.id, status: "RECORDING" }, data: { status: "CANCELED" } });
  return panelFor(access, row);
}

/** "Xử lý lại": FAILED (hoặc kẹt quá lâu) → chạy lại đúng bước bị lỗi (chép lời nếu chưa có transcript, không thì viết biên bản). */
export async function retryMeetingRecording(recordingId: string): Promise<MeetingPanel | null> {
  const access = await requireCalendarAccess();
  const { rec, row } = await loadOwnRecording(access, recordingId);
  const step = retryStep(rec, new Date());
  if (!step) throw new ActionError(CANNOT_RETRY);
  const moved = await db.meetingRecording.updateMany({
    where: { id: rec.id, status: rec.status, updatedAt: rec.updatedAt },
    data: { status: step, error: null },
  });
  if (moved.count === 1) processInBackground(rec.id);
  return panelFor(access, row);
}

// ---------- Cài đặt space ----------

export interface SpaceMeetingSettings {
  requireMeetingMinutes: boolean;
  /** Người xem bật / tắt được (quản trị space). */
  canManage: boolean;
}

export async function getSpaceMeetingSettings(spaceId: string): Promise<SpaceMeetingSettings> {
  const session = await requireAuth();
  const id = await assertSpaceAccess(session, spaceId, "read");
  const [space, canManage] = await Promise.all([
    db.space.findUnique({ where: { id }, select: { requireMeetingMinutes: true } }),
    canAccessSpace(session, id, "manage"),
  ]);
  return { requireMeetingMinutes: space?.requireMeetingMinutes === true, canManage };
}

/** Bật / tắt "Bắt buộc ghi biên bản AI" — chỉ quản trị space (người khác bị từ chối bằng ActionError). */
export async function setSpaceRequireMeetingMinutes(spaceId: string, value: boolean): Promise<SpaceMeetingSettings> {
  const session = await requireAuth();
  const id = await assertSpaceAccess(session, spaceId, "manage");
  const enabled = parseInput(z.boolean("Dữ liệu không hợp lệ"), value);
  await db.space.update({ where: { id }, data: { requireMeetingMinutes: enabled } });
  revalidatePath(`/spaces/${id}/settings`);
  return { requireMeetingMinutes: enabled, canManage: true };
}
