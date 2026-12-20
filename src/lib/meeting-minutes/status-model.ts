// Ghi biên bản họp (OGS-165) — luật trạng thái 1 lần ghi âm. THUẦN (client + server), test: status-model.test.ts.
//
//   RECORDING → UPLOADED (Dừng + tải xong) | CANCELED (Huỷ)
//   UPLOADED → TRANSCRIBING → SUMMARIZING → DONE
//   TRANSCRIBING | SUMMARIZING → FAILED
//   FAILED → TRANSCRIBING (Xử lý lại, chưa có transcript) | SUMMARIZING (Xử lý lại, đã có transcript)
//
// Mỗi sự kiện tối đa 1 lần ghi đang RECORDING (actions/meeting-recordings.ts khoá hàng sự kiện rồi mới tạo).

export const MEETING_STATUSES = ["RECORDING", "UPLOADED", "TRANSCRIBING", "SUMMARIZING", "DONE", "FAILED", "CANCELED"] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number];

const TRANSITIONS: Readonly<Record<MeetingStatus, readonly MeetingStatus[]>> = {
  RECORDING: ["UPLOADED", "CANCELED"],
  UPLOADED: ["TRANSCRIBING"],
  TRANSCRIBING: ["SUMMARIZING", "FAILED"],
  SUMMARIZING: ["DONE", "FAILED"],
  DONE: [],
  FAILED: ["TRANSCRIBING", "SUMMARIZING"],
  CANCELED: [],
};

export function canTransition(from: MeetingStatus, to: MeetingStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Ghi tối đa 3 giờ — tới hạn thì trình duyệt tự dừng và tải lên. */
export const MAX_RECORDING_SEC = 3 * 60 * 60;
/** Lần ghi RECORDING quá lâu (tab bị đóng giữa chừng, mất bản ghi) → coi như bỏ, cho bắt đầu lần mới. */
export const STALE_RECORDING_MS = (MAX_RECORDING_SEC + 30 * 60) * 1000;
/** Đang chép lời / viết biên bản mà không đổi gì quá lâu (máy chủ khởi động lại giữa chừng) → cho "Xử lý lại". */
export const STALE_PROCESSING_MS = 60 * 60 * 1000;

export const isProcessing = (status: MeetingStatus): boolean =>
  status === "UPLOADED" || status === "TRANSCRIBING" || status === "SUMMARIZING";

/** Lần ghi đang RECORDING đã bỏ dở (quá 3,5 giờ). */
export function isStaleRecording(rec: { status: MeetingStatus; createdAt: Date }, now: Date): boolean {
  return rec.status === "RECORDING" && now.getTime() - rec.createdAt.getTime() > STALE_RECORDING_MS;
}

/**
 * "Xử lý lại" chạy từ bước nào: FAILED → TRANSCRIBING nếu chưa có transcript, SUMMARIZING nếu đã có. Đang xử lý mà đứng yên quá
 * STALE_PROCESSING_MS → chạy lại từ bước tương ứng. Còn lại → null (không xử lý lại được).
 */
export function retryStep(
  rec: { status: MeetingStatus; transcript: string | null; audioKey: string | null; updatedAt: Date },
  now: Date,
): "TRANSCRIBING" | "SUMMARIZING" | null {
  const stuck = isProcessing(rec.status) && now.getTime() - rec.updatedAt.getTime() > STALE_PROCESSING_MS;
  if (rec.status !== "FAILED" && !stuck) return null;
  if (rec.transcript && rec.transcript.trim()) return "SUMMARIZING";
  return rec.audioKey ? "TRANSCRIBING" : null;
}

// ---------- Lý do lỗi (lưu ở cột error, hiện cho người dùng — có bản dịch serverErrors) ----------

export const MEETING_ERRORS = {
  notConfigured: "Chưa cấu hình dịch vụ chép lời / AI",
  emptyTranscript: "Không nghe được nội dung",
  transcribeFailed: "Dịch vụ chép lời đang lỗi — bấm Xử lý lại sau ít phút",
  transcribeTimeout: "Chép lời quá lâu chưa xong — bấm Xử lý lại",
  summarizeFailed: "Dịch vụ AI đang lỗi — bấm Xử lý lại sau ít phút",
  badAiResult: "AI trả biên bản không đúng mẫu — bấm Xử lý lại",
  memoryFailed: "Không lưu được biên bản vào Bộ nhớ — bấm Xử lý lại",
  noMemoryFolder: "Không tìm được thư mục Bộ nhớ của space cho biên bản",
  unknown: "Có lỗi khi xử lý bản ghi — bấm Xử lý lại",
} as const;

/** Lỗi có lý do hiện được cho người dùng (lưu vào cột error). Lỗi khác → MEETING_ERRORS.unknown. */
export class MeetingStepError extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = "MeetingStepError";
  }
}

const ERROR_MAX = 500;

export function failureReason(err: unknown): string {
  return (err instanceof MeetingStepError ? err.reason : MEETING_ERRORS.unknown).slice(0, ERROR_MAX);
}
