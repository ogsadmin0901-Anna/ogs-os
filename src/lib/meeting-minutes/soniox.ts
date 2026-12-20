// Ghi biên bản họp (OGS-165) — chép lời bằng Soniox (API chép lời file bất đồng bộ, có tiếng Việt). Test: soniox.test.ts (fetch giả).
// Env: SONIOX_API_KEY (bắt buộc), SONIOX_MODEL (tuỳ chọn, mặc định DEFAULT_SONIOX_MODEL). Thiếu key → MeetingStepError(notConfigured).
// Luồng: POST /transcriptions (audio_url = presigned GET của R2, gợi ý tiếng Việt, tách người nói) → hỏi trạng thái tới completed /
// error → GET /transcript (mẩu chữ + người nói) → xoá bản chép lời trên Soniox (không để dữ liệu họp ở dịch vụ ngoài).

import { transcriptFromTokens, type TranscriptToken } from "./prompt-model";
import { MEETING_ERRORS, MeetingStepError } from "./status-model";
import { envValue, httpErrorSummary, type Transcriber } from "./services";

export const SONIOX_API_BASE = "https://api.soniox.com/v1";
export const DEFAULT_SONIOX_MODEL = "stt-async-v3";
/** Gợi ý ngôn ngữ: tiếng Việt, có xen tiếng Anh (thuật ngữ). */
export const SONIOX_LANGUAGE_HINTS: readonly string[] = ["vi", "en"];

const POLL_MS = 5_000;
/** File 3 giờ thường chép xong trong vài phút; quá hạn này → lỗi "quá lâu", người bấm Xử lý lại. */
const TIMEOUT_MS = 45 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 60_000;

export interface SonioxOptions {
  env?: Readonly<Record<string, string | undefined>>;
  fetchImpl?: typeof fetch;
  pollMs?: number;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function failed(step: string, detail: string): MeetingStepError {
  console.error(`[meeting-minutes] Soniox ${step} lỗi:`, detail);
  return new MeetingStepError(MEETING_ERRORS.transcribeFailed);
}

export function sonioxTranscriber(opts: SonioxOptions = {}): Transcriber {
  const env = opts.env ?? process.env;
  const doFetch = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? defaultSleep;
  const now = opts.now ?? Date.now;
  const pollMs = opts.pollMs ?? POLL_MS;
  const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS;

  return {
    async transcribe({ audioUrl, referenceId }) {
      const apiKey = envValue("SONIOX_API_KEY", env);
      if (!apiKey) throw new MeetingStepError(MEETING_ERRORS.notConfigured);
      const model = envValue("SONIOX_MODEL", env) ?? DEFAULT_SONIOX_MODEL;
      const headers = { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };
      const call = async (path: string, init: RequestInit = {}) => {
        try {
          return await doFetch(`${SONIOX_API_BASE}${path}`, { ...init, headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
        } catch (err) {
          throw failed(path, err instanceof Error ? err.name : "fetch");
        }
      };

      const created = await call("/transcriptions", {
        method: "POST",
        body: JSON.stringify({
          model,
          audio_url: audioUrl,
          language_hints: SONIOX_LANGUAGE_HINTS,
          enable_speaker_diarization: true,
          client_reference_id: referenceId,
        }),
      });
      if (!created.ok) throw failed("tạo", await httpErrorSummary(created));
      const { id } = (await created.json()) as { id?: string };
      if (!id) throw failed("tạo", "không có id");

      try {
        const deadline = now() + timeoutMs;
        for (;;) {
          const res = await call(`/transcriptions/${encodeURIComponent(id)}`);
          if (!res.ok) throw failed("trạng thái", await httpErrorSummary(res));
          const job = (await res.json()) as { status?: string; error_message?: string | null };
          if (job.status === "completed") break;
          if (job.status === "error") throw failed("chép lời", job.error_message?.slice(0, 200) ?? "error");
          if (now() >= deadline) throw new MeetingStepError(MEETING_ERRORS.transcribeTimeout);
          await sleep(pollMs);
        }
        const res = await call(`/transcriptions/${encodeURIComponent(id)}/transcript`);
        if (!res.ok) throw failed("lấy chữ", await httpErrorSummary(res));
        const data = (await res.json()) as { text?: string; tokens?: TranscriptToken[] };
        const tokens = Array.isArray(data.tokens) ? data.tokens : [];
        return tokens.length > 0 ? transcriptFromTokens(tokens) : (data.text ?? "").trim();
      } finally {
        // Không giữ bản chép lời ở Soniox (lỗi xoá chỉ ghi log).
        await call(`/transcriptions/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => undefined);
      }
    },
  };
}
