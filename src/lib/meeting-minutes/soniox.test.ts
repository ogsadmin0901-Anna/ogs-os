import { test } from "node:test";
import assert from "node:assert/strict";
import { SONIOX_API_BASE, SONIOX_LANGUAGE_HINTS, sonioxTranscriber } from "./soniox";
import { MEETING_ERRORS, MeetingStepError } from "./status-model";

// Soniox (chép lời file bất đồng bộ) với fetch GIẢ — không gọi mạng thật, key chỉ là chuỗi thử.
const FAKE_KEY = "test-soniox-key";

type Call = { method: string; path: string; body: unknown; auth: string | undefined };

/** Soniox giả: tạo → `pending` lượt "processing" → completed (hoặc error) → transcript. */
function fakeSoniox(opts: { pending?: number; jobStatus?: "completed" | "error"; createStatus?: number; tokens?: unknown[] } = {}) {
  const calls: Call[] = [];
  let polls = 0;
  const fetchImpl = (async (url: string, init: RequestInit = {}) => {
    const path = url.slice(SONIOX_API_BASE.length);
    const method = init.method ?? "GET";
    calls.push({ method, path, body: init.body ? JSON.parse(String(init.body)) : null, auth: (init.headers as Record<string, string>)?.Authorization });
    if (method === "POST" && path === "/transcriptions") {
      return opts.createStatus ? new Response("bad", { status: opts.createStatus }) : Response.json({ id: "tr1" });
    }
    if (method === "DELETE") return new Response(null, { status: 204 });
    if (path === "/transcriptions/tr1") {
      polls += 1;
      if (polls <= (opts.pending ?? 1)) return Response.json({ status: "processing" });
      return Response.json(opts.jobStatus === "error" ? { status: "error", error_message: "audio decode" } : { status: "completed" });
    }
    if (path === "/transcriptions/tr1/transcript") {
      return Response.json({
        text: "Xin chào Chốt làm",
        tokens: opts.tokens ?? [
          { text: "Xin", speaker: "1" },
          { text: " chào", speaker: "1" },
          { text: " Chốt", speaker: "2" },
          { text: " làm", speaker: "2" },
        ],
      });
    }
    return new Response("not found", { status: 404 });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

const noSleep = async () => undefined;

function quiet<T>(fn: () => Promise<T>): Promise<T> {
  const original = console.error;
  const logged: unknown[] = [];
  console.error = (...args: unknown[]) => void logged.push(args);
  return fn().finally(() => {
    console.error = original;
    assert.ok(!JSON.stringify(logged).includes(FAKE_KEY), "log không được chứa key");
  });
}

test("thiếu SONIOX_API_KEY → 'Chưa cấu hình dịch vụ chép lời / AI', không gọi mạng", async () => {
  const s = fakeSoniox();
  const tr = sonioxTranscriber({ env: {}, fetchImpl: s.fetchImpl, sleep: noSleep });
  await assert.rejects(
    tr.transcribe({ audioUrl: "https://r2/x", referenceId: "rec1" }),
    (err) => err instanceof MeetingStepError && err.reason === MEETING_ERRORS.notConfigured,
  );
  assert.equal(s.calls.length, 0);
});

test("chép lời file: gợi ý tiếng Việt, tách người nói, chờ xong, ghép lượt nói, xoá bản trên Soniox", async () => {
  const s = fakeSoniox({ pending: 2 });
  const tr = sonioxTranscriber({ env: { SONIOX_API_KEY: FAKE_KEY }, fetchImpl: s.fetchImpl, sleep: noSleep });
  const text = await tr.transcribe({ audioUrl: "https://r2/meeting.webm?sig", referenceId: "rec1" });
  assert.equal(text, "Người 1: Xin chào\nNgười 2: Chốt làm");
  const create = s.calls[0];
  assert.equal(create.method, "POST");
  assert.equal(create.auth, `Bearer ${FAKE_KEY}`);
  const body = create.body as Record<string, unknown>;
  assert.equal(body.audio_url, "https://r2/meeting.webm?sig");
  assert.deepEqual(body.language_hints, SONIOX_LANGUAGE_HINTS);
  assert.ok((SONIOX_LANGUAGE_HINTS as readonly string[]).includes("vi"));
  assert.equal(body.enable_speaker_diarization, true);
  assert.equal(body.client_reference_id, "rec1");
  assert.equal(s.calls.filter((c) => c.path === "/transcriptions/tr1" && c.method === "GET").length, 3);
  assert.deepEqual(s.calls.at(-1), { method: "DELETE", path: "/transcriptions/tr1", body: null, auth: `Bearer ${FAKE_KEY}` });
});

test("không có tokens → dùng text", async () => {
  const s = fakeSoniox({ tokens: [] });
  const tr = sonioxTranscriber({ env: { SONIOX_API_KEY: FAKE_KEY }, fetchImpl: s.fetchImpl, sleep: noSleep });
  assert.equal(await tr.transcribe({ audioUrl: "u", referenceId: "r" }), "Xin chào Chốt làm");
});

test("Soniox trả lỗi khi tạo / khi chép → 'Dịch vụ chép lời đang lỗi', log không lộ key; vẫn xoá bản đã tạo", async () => {
  const bad = fakeSoniox({ createStatus: 401 });
  await quiet(() =>
    assert.rejects(
      sonioxTranscriber({ env: { SONIOX_API_KEY: FAKE_KEY }, fetchImpl: bad.fetchImpl, sleep: noSleep }).transcribe({ audioUrl: "u", referenceId: "r" }),
      (err) => err instanceof MeetingStepError && err.reason === MEETING_ERRORS.transcribeFailed && !err.message.includes(FAKE_KEY),
    ),
  );

  const jobError = fakeSoniox({ jobStatus: "error" });
  await quiet(() =>
    assert.rejects(
      sonioxTranscriber({ env: { SONIOX_API_KEY: FAKE_KEY }, fetchImpl: jobError.fetchImpl, sleep: noSleep }).transcribe({ audioUrl: "u", referenceId: "r" }),
      (err) => err instanceof MeetingStepError && err.reason === MEETING_ERRORS.transcribeFailed,
    ),
  );
  assert.equal(jobError.calls.at(-1)?.method, "DELETE");
});

test("chép lời quá hạn chờ → 'Chép lời quá lâu chưa xong'", async () => {
  const s = fakeSoniox({ pending: 1000 });
  let clock = 0;
  const tr = sonioxTranscriber({
    env: { SONIOX_API_KEY: FAKE_KEY },
    fetchImpl: s.fetchImpl,
    sleep: async (ms) => void (clock += ms),
    now: () => clock,
    pollMs: 1000,
    timeoutMs: 5000,
  });
  await assert.rejects(
    tr.transcribe({ audioUrl: "u", referenceId: "r" }),
    (err) => err instanceof MeetingStepError && err.reason === MEETING_ERRORS.transcribeTimeout,
  );
  assert.equal(s.calls.at(-1)?.method, "DELETE");
});
