// Ghi biên bản họp (OGS-165) — viết biên bản bằng Claude (Messages API, gọi bằng fetch). Test: claude.test.ts (fetch giả).
// Env: ANTHROPIC_API_KEY (bắt buộc), MEETING_MINUTES_MODEL (tuỳ chọn, mặc định DEFAULT_MINUTES_MODEL). Thiếu key →
// MeetingStepError(notConfigured). Lỗi dịch vụ → MeetingStepError(summarizeFailed); log chỉ có mã lỗi, không có key.

import { MEETING_ERRORS, MeetingStepError } from "./status-model";
import { envValue, httpErrorSummary, type MinutesAi } from "./services";

export const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";
export const ANTHROPIC_VERSION = "2023-06-01";
export const DEFAULT_MINUTES_MODEL = "claude-sonnet-5-5";
const MAX_TOKENS = 8_000;
const REQUEST_TIMEOUT_MS = 10 * 60 * 1000;

export interface ClaudeOptions {
  env?: Readonly<Record<string, string | undefined>>;
  fetchImpl?: typeof fetch;
}

function failed(detail: string): MeetingStepError {
  console.error("[meeting-minutes] Claude lỗi:", detail);
  return new MeetingStepError(MEETING_ERRORS.summarizeFailed);
}

export function minutesModel(env: Readonly<Record<string, string | undefined>> = process.env): string {
  return envValue("MEETING_MINUTES_MODEL", env) ?? DEFAULT_MINUTES_MODEL;
}

export function claudeMinutesAi(opts: ClaudeOptions = {}): MinutesAi {
  const env = opts.env ?? process.env;
  const doFetch = opts.fetchImpl ?? fetch;
  return {
    async complete({ system, user }) {
      const apiKey = envValue("ANTHROPIC_API_KEY", env);
      if (!apiKey) throw new MeetingStepError(MEETING_ERRORS.notConfigured);
      let res: Response;
      try {
        res = await doFetch(ANTHROPIC_MESSAGES_URL, {
          method: "POST",
          headers: { "x-api-key": apiKey, "anthropic-version": ANTHROPIC_VERSION, "content-type": "application/json" },
          body: JSON.stringify({ model: minutesModel(env), max_tokens: MAX_TOKENS, system, messages: [{ role: "user", content: user }] }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch (err) {
        throw failed(err instanceof Error ? err.name : "fetch");
      }
      if (!res.ok) throw failed(await httpErrorSummary(res));
      const data = (await res.json().catch(() => null)) as { content?: { type?: string; text?: string }[] } | null;
      const text = (data?.content ?? [])
        .filter((part) => part.type === "text" && typeof part.text === "string")
        .map((part) => part.text)
        .join("");
      if (!text.trim()) throw failed("trả lời rỗng");
      return text;
    },
  };
}
