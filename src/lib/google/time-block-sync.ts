import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { vnYmd } from "@/lib/calendar-time";
import { googleAccessToken, googleAccountEmail, GoogleNotConnectedError } from "./account";
import { deleteEvent, insertMeetEvent, patchEvent } from "./calendar-api";
import { googleConfig } from "./config";
import { attendeeEmailList, buildEventBody, meetEventChange, type MeetEventInput } from "./meet-event";

// Sự kiện Calendar QMS có Google Meet ↔ sự kiện trên Google Calendar của người bật Meet (`googleOwnerId`).
// Tạo: cần người bật đã kết nối Google (không thì báo lỗi, không tạo gì). Sửa / xoá: đồng bộ TRƯỚC khi ghi DB → Google lỗi
// thì báo lỗi, QMS giữ nguyên; người sở hữu đã ngắt kết nối → bỏ qua đồng bộ (link Meet cũ vẫn vào được).

/** Nội dung sự kiện QMS liên quan tới Google. */
export interface BlockMeetSnapshot {
  title: string;
  notes: string | null;
  startAt: Date;
  endAt: Date;
  /** Người mời vào sự kiện Google: chủ lịch + người tham gia, đã lọc người không thấy nội dung khối (time-blocks.ts). */
  inviteeIds: string[];
  /** OGS-371: email khách mời bên ngoài của cuộc họp (không phải người dùng Ogs OS). */
  guestEmails?: string[];
  /** OGS-371: địa điểm / link họp. */
  location?: string | null;
  /** OGS-371: Meeting ID — đánh dấu sự kiện Google là bản của cuộc họp (Lịch Ogs OS không hiện trùng). */
  meetingId?: string | null;
  /** OGS-371: đường dẫn mở trên Ogs OS (mặc định /calendar?date=). */
  qmsPath?: string;
}

export interface BlockMeetFields {
  meetUrl: string;
  googleEventId: string;
  googleOwnerId: string;
}

/** Email mời của từng người: email Google đã kết nối (họ đăng nhập Meet bằng nó), không thì email liên hệ trong hồ sơ. */
async function inviteEmails(userIds: string[]): Promise<Map<string, string | null>> {
  const users = await db.user.findMany({
    where: { id: { in: [...new Set(userIds)] } },
    select: { id: true, contactEmail: true, googleAccount: { select: { email: true } } },
  });
  return new Map(users.map((user) => [user.id, user.googleAccount?.email ?? user.contactEmail ?? null]));
}

function toInput(snapshot: BlockMeetSnapshot, emails: Map<string, string | null>, organizerEmail: string | null): MeetEventInput {
  const base = googleConfig()?.baseUrl ?? null;
  return {
    title: snapshot.title,
    notes: snapshot.notes,
    startAt: snapshot.startAt,
    endAt: snapshot.endAt,
    attendeeEmails: attendeeEmailList([...snapshot.inviteeIds.map((id) => emails.get(id)), ...(snapshot.guestEmails ?? [])], organizerEmail),
    qmsUrl: base ? `${base}${snapshot.qmsPath ?? `/calendar?date=${vnYmd(snapshot.startAt)}`}` : null,
    location: snapshot.location ?? null,
    meetingId: snapshot.meetingId ?? null,
  };
}

const NOT_CONNECTED = "Kết nối Google (trong form sự kiện) trước khi thêm Google Meet";

/** Tạo sự kiện Google + phòng Meet trên lịch Google của `actorId`. */
export async function createBlockMeet(actorId: string, snapshot: BlockMeetSnapshot): Promise<BlockMeetFields> {
  let token: string;
  try {
    token = await googleAccessToken(actorId);
  } catch (err) {
    if (err instanceof GoogleNotConnectedError) throw new ActionError(NOT_CONNECTED);
    console.error("[google] lấy access token thất bại", err);
    throw new ActionError("Không kết nối được Google, vui lòng thử lại");
  }
  const [emails, organizerEmail] = await Promise.all([
    inviteEmails(snapshot.inviteeIds),
    googleAccountEmail(actorId),
  ]);
  try {
    const created = await insertMeetEvent(token, buildEventBody(toInput(snapshot, emails, organizerEmail), randomUUID()));
    return { meetUrl: created.meetUrl, googleEventId: created.eventId, googleOwnerId: actorId };
  } catch (err) {
    console.error("[google] tạo Google Meet thất bại", err);
    throw new ActionError("Không tạo được Google Meet, vui lòng thử lại");
  }
}

/** Token của người sở hữu sự kiện Google; null = họ đã ngắt kết nối → bỏ qua đồng bộ. */
async function ownerToken(googleOwnerId: string): Promise<string | null> {
  try {
    return await googleAccessToken(googleOwnerId);
  } catch (err) {
    if (err instanceof GoogleNotConnectedError) {
      console.warn("[google] người sở hữu sự kiện Google đã ngắt kết nối — bỏ qua đồng bộ", googleOwnerId);
      return null;
    }
    console.error("[google] lấy access token thất bại", err);
    throw new ActionError("Không kết nối được Google để cập nhật sự kiện, vui lòng thử lại");
  }
}

/**
 * Đẩy thay đổi (giờ / tiêu đề / mô tả / người tham gia) sang sự kiện Google. Không đổi gì liên quan → không gọi Google.
 * "gone" = sự kiện đã bị xoá bên Google → người gọi bỏ liên kết (không để QMS kẹt, sửa lần nào cũng lỗi).
 */
export async function syncBlockMeet(
  link: { googleOwnerId: string; googleEventId: string },
  prev: BlockMeetSnapshot,
  next: BlockMeetSnapshot,
  /** OGS-371: Thử lại đồng bộ — đẩy lại toàn bộ dù không thấy gì khác (lần trước có thể đã lỗi giữa chừng). */
  opts: { force?: boolean } = {},
): Promise<"synced" | "skipped" | "gone"> {
  const [emails, organizerEmail] = await Promise.all([
    inviteEmails([...prev.inviteeIds, ...next.inviteeIds]),
    googleAccountEmail(link.googleOwnerId),
  ]);
  const nextInput = toInput(next, emails, organizerEmail);
  const diff = meetEventChange(toInput(prev, emails, organizerEmail), nextInput);
  const change = opts.force ? { changed: true, notify: diff.notify } : diff;
  if (!change.changed) return "skipped";
  const token = await ownerToken(link.googleOwnerId);
  if (!token) return "skipped";
  try {
    const found = await patchEvent(token, link.googleEventId, buildEventBody(nextInput), change.notify ? "all" : "none");
    if (!found) console.warn("[google] sự kiện Google đã bị xoá — bỏ liên kết Meet", link.googleEventId);
    return found ? "synced" : "gone";
  } catch (err) {
    console.error("[google] cập nhật sự kiện Google thất bại", err);
    throw new ActionError("Không cập nhật được sự kiện trên Google Calendar, vui lòng thử lại");
  }
}

/** Xoá sự kiện Google (người được mời nhận mail huỷ). Bỏ Meet hoặc xoá sự kiện QMS đều gọi hàm này. */
export async function removeBlockMeet(link: { googleOwnerId: string; googleEventId: string }): Promise<void> {
  const token = await ownerToken(link.googleOwnerId);
  if (!token) return;
  try {
    await deleteEvent(token, link.googleEventId, "all");
  } catch (err) {
    console.error("[google] xoá sự kiện Google thất bại", err);
    throw new ActionError("Không xoá được sự kiện trên Google Calendar, vui lòng thử lại");
  }
}
