import type { MeetingAreaValue, MeetingModeValue, MeetingRsvpValue, MeetingStatusValue } from "./meeting-model";

// OGS-371 — kiểu dữ liệu cuộc họp trả về trình duyệt (src/actions/meetings.ts) — dùng chung form, chi tiết và lịch.

export interface MeetingPerson {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

/** 1 lựa chọn Không gian của form: "Khác" (không thuộc space) hoặc 1 Không gian + space thật của nó. */
export interface MeetingAreaOption {
  area: MeetingAreaValue;
  spaceId: string | null;
  spaceName: string | null;
}

/** Dữ liệu mở form Tạo / Sửa cuộc họp. */
export interface MeetingFormSetup {
  me: MeetingPerson;
  /** Người mời được (người dùng đang hoạt động, không gồm tài khoản hệ thống / bot), đã sắp tên. */
  people: MeetingPerson[];
  /** Người chủ trì chọn được: chính mình + người mình xếp lịch hộ được; `googleConnected` = đã kết nối Google (đồng bộ / mời khách). */
  organizers: (MeetingPerson & { googleConnected: boolean })[];
  /** Không gian tạo được cuộc họp (rỗng = không tạo được). */
  areas: MeetingAreaOption[];
  /** Ô Khách mời bên ngoài — chỉ CEO / Quản lý. */
  canInviteGuests: boolean;
  /** Máy chủ đã bật Google. */
  googleConfigured: boolean;
}

/** Dữ liệu gửi lên khi tạo / sửa (sửa = thay toàn bộ nội dung của chính cuộc họp đó). */
export interface MeetingInput {
  title: string;
  area: MeetingAreaValue;
  customerId?: string | null;
  brandId?: string | null;
  projectId?: string | null;
  /** Bỏ trống = người tạo. */
  organizerId?: string | null;
  attendeeIds: string[];
  guestEmails: string[];
  /** ISO. */
  startAt: string;
  endAt: string;
  mode: MeetingModeValue;
  location?: string | null;
  agenda?: string | null;
  workingLink?: string | null;
  googleSync: boolean;
}

/** Cảnh báo sau khi lưu (cuộc họp ĐÃ lưu trong Ogs OS). */
export type MeetingWarning = "googleNotConnected" | "guestsDropped" | "googleSyncFailed";

export interface MeetingSaveResult {
  id: string;
  warnings: MeetingWarning[];
}

export interface MeetingConflictView {
  person: MeetingPerson;
  /** ISO. */
  busy: { startAt: string; endAt: string }[];
}

export interface MeetingParticipant extends MeetingPerson {
  rsvp: MeetingRsvpValue;
  isOrganizer: boolean;
}

export interface MeetingDetail {
  id: string;
  title: string;
  status: MeetingStatusValue;
  startAt: string;
  endAt: string;
  area: MeetingAreaValue;
  space: { id: string; name: string } | null;
  customer: { id: string; name: string } | null;
  brand: { id: string; name: string } | null;
  project: { id: string; name: string } | null;
  organizer: MeetingPerson;
  createdBy: MeetingPerson;
  mode: MeetingModeValue;
  /** Link họp (Online) / địa điểm (Offline) người dùng nhập. */
  location: string | null;
  /** Link Google Meet tạo khi đồng bộ Google. */
  meetUrl: string | null;
  agenda: string | null;
  workingLink: string | null;
  google: {
    sync: boolean;
    /** Đã có sự kiện trên Google Calendar của người chủ trì. */
    synced: boolean;
    /** Lỗi đồng bộ gần nhất (null = ổn). */
    error: string | null;
  };
  /** Người chủ trì đứng đầu (luôn Tham dự), rồi người tham dự theo tên. */
  participants: MeetingParticipant[];
  guests: { email: string; rsvp: MeetingRsvpValue }[];
  me: {
    isOrganizer: boolean;
    /** Trả lời của người xem (null = không phải người tham dự). */
    rsvp: MeetingRsvpValue | null;
    canEdit: boolean;
    canCancel: boolean;
    canComplete: boolean;
    canRsvp: boolean;
  };
}
