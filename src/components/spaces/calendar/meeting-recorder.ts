"use client";

import { toast } from "sonner";
import { cancelMeetingRecording, finishMeetingRecording, requestMeetingUpload } from "@/actions/meeting-recordings";
import { actionErrorMessage } from "@/lib/action-error";
import { AUDIO_BITS_PER_SECOND, RECORDER_MIME_CANDIDATES } from "@/lib/meeting-minutes/audio-model";
import type { MeetingPanel } from "@/lib/meeting-minutes/panel-model";

// Ghi biên bản họp (OGS-165) — bộ ghi âm của trình duyệt (MediaRecorder, webm/opus; Safari: mp4). Nằm NGOÀI React (1 bản / tab) →
// đóng hộp chi tiết sự kiện hay chuyển trang trong app vẫn ghi tiếp; thanh nổi (meeting-recorder-pill.tsx) luôn có nút Dừng.
// Dừng (hoặc tự dừng khi đủ 3 giờ) → xin link → tải file thẳng lên R2 → báo server (UPLOADED, server xử lý nền). Tải lỗi → giữ file
// trong bộ nhớ tab để "Tải lại". Đang ghi / chưa tải xong mà đóng tab → trình duyệt hỏi lại (beforeunload); đóng hẳn thì mất bản ghi.

export type RecorderSnapshot =
  | { phase: "idle"; lastPanel: MeetingPanel | null }
  | { phase: "recording"; blockId: string; recordingId: string; startedAt: number; external: boolean }
  | { phase: "uploading"; blockId: string; recordingId: string }
  | { phase: "upload-failed"; blockId: string; recordingId: string; message: string };

/** Câu báo (đã dịch) — thanh nổi gắn ở layout đặt khi tải trang. */
export interface RecorderMessages {
  uploaded: string;
  uploadFailed: string;
  emptyRecording: string;
  autoStopped: string;
}

const IDLE: RecorderSnapshot = { phase: "idle", lastPanel: null };
let state: RecorderSnapshot = IDLE;
const listeners = new Set<() => void>();
let messages: RecorderMessages | null = null;

interface Media {
  recorder: MediaRecorder;
  stream: MediaStream;
  chunks: Blob[];
  mimeType: string;
  timer: ReturnType<typeof setTimeout>;
}
let media: Media | null = null;
/** File đã ghi xong nhưng tải lên lỗi — giữ để "Tải lại". */
let pending: { blob: Blob; mimeType: string; durationSec: number } | null = null;

function set(next: RecorderSnapshot): void {
  state = next;
  if (next.phase === "idle") window.removeEventListener("beforeunload", warnBeforeUnload);
  else window.addEventListener("beforeunload", warnBeforeUnload);
  for (const listener of listeners) listener();
}

function warnBeforeUnload(event: BeforeUnloadEvent): void {
  event.preventDefault();
  // Trình duyệt cũ cần returnValue để hiện hộp hỏi.
  event.returnValue = "";
}

export const recorderStore = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot: (): RecorderSnapshot => state,
  getServerSnapshot: (): RecorderSnapshot => IDLE,
};

export function setRecorderMessages(next: RecorderMessages): void {
  messages = next;
}

export class MicrophoneDeniedError extends Error {}
export class RecorderUnsupportedError extends Error {}

/** Xin quyền micro (phải gọi ngay trong cú bấm của người dùng). Từ chối / không có micro → MicrophoneDeniedError. */
export async function requestMicrophone(): Promise<MediaStream> {
  if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    throw new RecorderUnsupportedError();
  }
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    throw new MicrophoneDeniedError();
  }
}

export function releaseMicrophone(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop();
}

function pickMimeType(): string {
  return RECORDER_MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

/** Bắt đầu ghi (server đã tạo lần ghi `recordingId`). Tới `maxSec` thì tự dừng và tải lên. */
export function beginRecording(stream: MediaStream, input: { blockId: string; recordingId: string; maxSec: number; external: boolean }): void {
  if (state.phase !== "idle") {
    releaseMicrophone(stream);
    return;
  }
  const mimeType = pickMimeType();
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: AUDIO_BITS_PER_SECOND } : { audioBitsPerSecond: AUDIO_BITS_PER_SECOND });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  const timer = setTimeout(() => {
    if (messages) toast.info(messages.autoStopped);
    void stopAndUpload();
  }, input.maxSec * 1000);
  media = { recorder, stream, chunks, mimeType: recorder.mimeType || mimeType, timer };
  // Cắt khúc mỗi 10 giây (giữ dữ liệu dần, không dồn 1 khối lớn cuối buổi).
  recorder.start(10_000);
  set({ phase: "recording", blockId: input.blockId, recordingId: input.recordingId, startedAt: Date.now(), external: input.external });
}

/** Dừng MediaRecorder + nhả micro → file đã ghi. */
function halt(): Promise<{ blob: Blob; mimeType: string }> {
  const current = media;
  media = null;
  if (!current) return Promise.resolve({ blob: new Blob(), mimeType: "" });
  clearTimeout(current.timer);
  return new Promise((resolve) => {
    const done = () => {
      releaseMicrophone(current.stream);
      const type = current.mimeType || current.chunks[0]?.type || "audio/webm";
      resolve({ blob: new Blob(current.chunks, { type }), mimeType: type });
    };
    if (current.recorder.state === "inactive") done();
    else {
      current.recorder.onstop = done;
      current.recorder.stop();
    }
  });
}

async function upload(blockId: string, recordingId: string): Promise<MeetingPanel | null> {
  const file = pending;
  if (!file) return null;
  set({ phase: "uploading", blockId, recordingId });
  try {
    const ticket = await requestMeetingUpload(recordingId, { mimeType: file.mimeType, size: file.blob.size });
    const res = await fetch(ticket.uploadUrl, { method: "PUT", headers: ticket.headers, body: file.blob });
    if (!res.ok) throw new Error(`upload ${res.status}`);
    const panel = await finishMeetingRecording(recordingId, { key: ticket.key, durationSec: file.durationSec });
    pending = null;
    set({ phase: "idle", lastPanel: panel });
    if (messages) toast.success(messages.uploaded);
    return panel;
  } catch (err) {
    const message = actionErrorMessage(err, messages?.uploadFailed ?? "");
    set({ phase: "upload-failed", blockId, recordingId, message });
    toast.error(message);
    return null;
  }
}

/** Dừng ghi và tải file lên. */
export async function stopAndUpload(): Promise<MeetingPanel | null> {
  if (state.phase !== "recording") return null;
  const { blockId, recordingId, startedAt } = state;
  set({ phase: "uploading", blockId, recordingId });
  const durationSec = Math.round((Date.now() - startedAt) / 1000);
  const { blob, mimeType } = await halt();
  if (blob.size === 0) {
    // Không có dữ liệu (micro bị tắt ngay) → huỷ lần ghi, không tải file rỗng.
    if (messages) toast.error(messages.emptyRecording);
    return discard(recordingId);
  }
  pending = { blob, mimeType, durationSec };
  return upload(blockId, recordingId);
}

/** Tải lại file đã ghi (lần tải trước lỗi). */
export function retryUpload(): Promise<MeetingPanel | null> {
  if (state.phase !== "upload-failed") return Promise.resolve(null);
  return upload(state.blockId, state.recordingId);
}

async function discard(recordingId: string): Promise<MeetingPanel | null> {
  pending = null;
  try {
    const panel = await cancelMeetingRecording(recordingId);
    set({ phase: "idle", lastPanel: panel });
    return panel;
  } catch {
    // Lần ghi đã dừng / huỷ ở nơi khác — vẫn về trạng thái rảnh.
    set({ phase: "idle", lastPanel: null });
    return null;
  }
}

/** Huỷ: bỏ bản ghi (đang ghi hoặc tải lỗi), báo server CANCELED. */
export async function cancelRecording(): Promise<MeetingPanel | null> {
  if (state.phase === "idle" || state.phase === "uploading") return null;
  const { recordingId } = state;
  await halt();
  return discard(recordingId);
}
