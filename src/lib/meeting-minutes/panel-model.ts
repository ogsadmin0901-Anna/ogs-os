// Ghi biên bản họp (OGS-165) — trạng thái khối "Biên bản họp" trong chi tiết sự kiện Lịch. THUẦN (client + server), test:
// panel-model.test.ts. Dữ liệu khối: actions/meeting-recordings.ts getMeetingPanel.

import type { MeetingStatus } from "./status-model";

/** Lần ghi gần nhất của sự kiện, đã lọc cho người xem (không có transcript / key file). */
export interface MeetingPanelRecording {
  id: string;
  status: MeetingStatus;
  /** Lý do lỗi (FAILED) theo ngôn ngữ người xem. */
  error: string | null;
  /** ISO — lúc bấm Ghi. */
  startedAt: string;
  startedByName: string;
  startedByMe: boolean;
  durationSec: number | null;
  /** Link "Xem biên bản" (DONE + file còn trong Bộ nhớ). */
  minutesHref: string | null;
  /** Hiện nút "Xử lý lại". */
  canRetry: boolean;
}

export interface MeetingPanel {
  blockId: string;
  /** Người xem được Ghi / Dừng / Huỷ / Xử lý lại (người tạo hoặc người tham gia sự kiện). */
  canRecord: boolean;
  /** Space bật "Bắt buộc ghi biên bản AI" và sự kiện có Meet. */
  required: boolean;
  /** Email khách ngoài OGS trong người tham gia. */
  externalGuests: string[];
  latest: MeetingPanelRecording | null;
  /** Sự kiện đã có lần ghi nào không bị huỷ (để biết "Chưa có biên bản"). */
  hasRecording: boolean;
}

/**
 * Ai được Ghi / Dừng / Huỷ / Xử lý lại: người tạo sự kiện, chủ lịch (sự kiện nằm trên lịch của họ) hoặc người tham gia.
 * Người khác (kể cả thành viên space xem được sự kiện) → không.
 */
export function canRecordMeeting(
  block: { userId: string; createdById: string | null; attendees: readonly { userId: string }[] },
  userId: string,
): boolean {
  return block.userId === userId || block.createdById === userId || block.attendees.some((a) => a.userId === userId);
}

/** Mở khối sớm hơn giờ bắt đầu bao lâu (người vào phòng sớm). */
export const MEETING_LEAD_MS = 10 * 60 * 1000;

export interface MandatoryView {
  /** Trong giờ họp: khối tự mở ở đầu chi tiết sự kiện, nút ghi nổi bật. */
  autoOpen: boolean;
  /** Hết giờ mà chưa có lần ghi nào: nhãn "Chưa có biên bản (space bắt buộc)". */
  missing: boolean;
}

export function mandatoryView(
  input: { required: boolean; startAt: Date; endAt: Date; hasRecording: boolean },
  now: Date,
): MandatoryView {
  if (!input.required) return { autoOpen: false, missing: false };
  const t = now.getTime();
  const inMeeting = t >= input.startAt.getTime() - MEETING_LEAD_MS && t < input.endAt.getTime();
  return { autoOpen: inMeeting, missing: !input.hasRecording && t >= input.endAt.getTime() };
}

/** Đồng hồ ghi: 65 → "01:05", 3725 → "1:02:05". */
export function formatElapsed(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
