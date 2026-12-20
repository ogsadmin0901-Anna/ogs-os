// Ghi biên bản họp (OGS-165) — xử lý nền 1 lần ghi sau khi tải file xong (after() ở actions/meeting-recordings.ts):
//   UPLOADED → TRANSCRIBING (Soniox) → SUMMARIZING (Claude + ghi Bộ nhớ) → DONE; lỗi ở bước nào → FAILED + lý do, giữ những gì đã có
//   (transcript) để "Xử lý lại" chạy tiếp đúng bước đó (status-model retryStep).
// Không đụng DB / dịch vụ trực tiếp — mọi thứ qua `deps` (store.ts nối Prisma + R2 + Bộ nhớ; soniox.ts; claude.ts) → test dùng bản giả
// (pipeline.test.ts). Mỗi bước đổi trạng thái có điều kiện (chỉ khi trạng thái còn đúng như lúc đọc) → 2 lượt chạy trùng không ghi đè nhau.

import {
  buildMinutesUserPrompt,
  isEmptyTranscript,
  MINUTES_SYSTEM_PROMPT,
  parseMinutesResult,
  renderMinutesMarkdown,
  type MeetingInfo,
} from "./prompt-model";
import { failureReason, MEETING_ERRORS, MeetingStepError, type MeetingStatus } from "./status-model";
import type { MinutesAi, Transcriber } from "./services";

export interface PipelineRecording {
  id: string;
  status: MeetingStatus;
  spaceId: string;
  projectId: string | null;
  startedById: string;
  audioKey: string | null;
  transcript: string | null;
  meeting: MeetingInfo;
}

export interface PipelinePatch {
  status: MeetingStatus;
  transcript?: string;
  minutesMd?: string;
  memoryFileId?: string;
  error?: string | null;
}

export interface PipelineStore {
  load(id: string): Promise<PipelineRecording | null>;
  /** Đổi trạng thái CHỈ KHI trạng thái hiện tại là `from`. Trả false = lượt khác đã đổi trước (dừng, không ghi gì thêm). */
  move(id: string, from: MeetingStatus, patch: PipelinePatch): Promise<boolean>;
  /** Link đọc file ghi âm ngắn hạn cho dịch vụ chép lời. */
  audioUrl(audioKey: string): Promise<string>;
  /** Ghi / cập nhật file biên bản (nguồn "Họp") vào Bộ nhớ → id file. `summary` = phần Tóm tắt (tóm tắt của file). */
  saveMinutes(rec: PipelineRecording, markdown: string, summary: string): Promise<string>;
}

export interface PipelineDeps {
  store: PipelineStore;
  transcriber: Transcriber;
  ai: MinutesAi;
}

/** Chạy tiếp lần ghi `id` từ trạng thái hiện tại. Trả trạng thái cuối (null = không có gì để chạy / lượt khác đang chạy). */
export async function runMeetingPipeline(id: string, deps: PipelineDeps): Promise<MeetingStatus | null> {
  const { store } = deps;
  const rec = await store.load(id);
  if (!rec) return null;
  let status = rec.status;
  if (status === "UPLOADED") {
    if (!(await store.move(id, "UPLOADED", { status: "TRANSCRIBING", error: null }))) return null;
    status = "TRANSCRIBING";
  }
  if (status !== "TRANSCRIBING" && status !== "SUMMARIZING") return null;

  try {
    let transcript = rec.transcript;
    if (status === "TRANSCRIBING") {
      if (!rec.audioKey) throw new MeetingStepError(MEETING_ERRORS.unknown);
      const text = await deps.transcriber.transcribe({ audioUrl: await store.audioUrl(rec.audioKey), referenceId: id });
      if (isEmptyTranscript(text)) throw new MeetingStepError(MEETING_ERRORS.emptyTranscript);
      if (!(await store.move(id, "TRANSCRIBING", { status: "SUMMARIZING", transcript: text }))) return null;
      transcript = text;
      status = "SUMMARIZING";
    }

    // Không có tiếng → không gọi Claude.
    if (!transcript || isEmptyTranscript(transcript)) throw new MeetingStepError(MEETING_ERRORS.emptyTranscript);
    const raw = await deps.ai.complete({ system: MINUTES_SYSTEM_PROMPT, user: buildMinutesUserPrompt(rec.meeting, transcript) });
    const content = parseMinutesResult(raw);
    const markdown = renderMinutesMarkdown(rec.meeting, content);
    let fileId: string;
    try {
      fileId = await store.saveMinutes(rec, markdown, content.summary);
    } catch (err) {
      if (err instanceof MeetingStepError) throw err;
      console.error("[meeting-minutes] ghi Bộ nhớ lỗi:", id, err);
      throw new MeetingStepError(MEETING_ERRORS.memoryFailed);
    }
    return (await store.move(id, "SUMMARIZING", { status: "DONE", minutesMd: markdown, memoryFileId: fileId, error: null })) ? "DONE" : null;
  } catch (err) {
    if (!(err instanceof MeetingStepError)) console.error("[meeting-minutes] xử lý lỗi:", id, err);
    return (await store.move(id, status, { status: "FAILED", error: failureReason(err) })) ? "FAILED" : null;
  }
}
