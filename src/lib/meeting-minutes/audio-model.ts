// Ghi biên bản họp (OGS-165) — file ghi âm trên R2. THUẦN, test: audio-model.test.ts.
// Key: `meeting-recordings/<recordingId>/<ms>-<32 hex>.<đuôi>` (thư mục meeting-recordings/, bảng ở lib/upload-route). Không có URL công
// khai: tải lên bằng presigned PUT, Soniox đọc bằng presigned GET ngắn hạn (storage.ts).

export const AUDIO_FOLDER = "meeting-recordings";
/** Ghi 3 giờ webm/opus ~32 kbps ≈ 45MB; Safari ghi mp4/AAC to hơn → chừa rộng. */
export const AUDIO_MAX_BYTES = 300 * 1024 * 1024;
/** Bit rate xin trình duyệt ghi (giọng nói, đủ cho chép lời). */
export const AUDIO_BITS_PER_SECOND = 32_000;

/** Kiểu file trình duyệt ghi được → đuôi file + Content-Type lưu R2. Chrome / Firefox: webm (opus); Safari: mp4 (AAC). */
const AUDIO_TYPES: Readonly<Record<string, { ext: string; mime: string }>> = {
  "audio/webm": { ext: "webm", mime: "audio/webm" },
  "audio/ogg": { ext: "ogg", mime: "audio/ogg" },
  "audio/mp4": { ext: "m4a", mime: "audio/mp4" },
};

/** "audio/webm;codecs=opus" → { ext: "webm", mime: "audio/webm" }; kiểu khác → null. */
export function audioTypeOf(mimeType: string): { ext: string; mime: string } | null {
  const base = mimeType.split(";")[0].trim().toLowerCase();
  return AUDIO_TYPES[base] ?? null;
}

/** Thứ tự kiểu ghi thử trên trình duyệt (MediaRecorder.isTypeSupported). */
export const RECORDER_MIME_CANDIDATES: readonly string[] = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];

export const audioKeyPrefix = (recordingId: string): string => `${AUDIO_FOLDER}/${recordingId}/`;

export function buildAudioKey(recordingId: string, ext: string, nowMs: number, randomHex: string): string {
  return `${audioKeyPrefix(recordingId)}${nowMs}-${randomHex}.${ext}`;
}

const KEY_TAIL_RE = /^\d{13}-[0-9a-f]{32}\.(webm|ogg|m4a)$/;

/** `key` là file ghi âm của ĐÚNG lần ghi này (đúng dạng buildAudioKey sinh) — chặn client gửi key của file khác. */
export function isAudioKeyOf(recordingId: string, key: unknown): key is string {
  if (typeof key !== "string" || key.length > 300) return false;
  const prefix = audioKeyPrefix(recordingId);
  return key.startsWith(prefix) && KEY_TAIL_RE.test(key.slice(prefix.length));
}
