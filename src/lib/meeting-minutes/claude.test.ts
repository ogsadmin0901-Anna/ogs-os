import { test } from "node:test";
import assert from "node:assert/strict";
import { ANTHROPIC_MESSAGES_URL, claudeMinutesAi, DEFAULT_MINUTES_MODEL, minutesModel } from "./claude";
import { MEETING_ERRORS, MeetingStepError } from "./status-model";

// Claude Messages API với fetch GIẢ — không gọi mạng thật, key chỉ là chuỗi thử.
const FAKE_KEY = "test-anthropic-key";

function quiet<T>(fn: () => Promise<T>): Promise<T> {
  const original = console.error;
  const logged: unknown[] = [];
  console.error = (...args: unknown[]) => void logged.push(args);
  return fn().finally(() => {
    console.error = original;
    assert.ok(!JSON.stringify(logged).includes(FAKE_KEY), "log không được chứa key");
  });
}

test("model mặc định claude-sonnet-5-5, đổi được bằng MEETING_MINUTES_MODEL", () => {
  assert.equal(DEFAULT_MINUTES_MODEL, "claude-sonnet-5-5");
  assert.equal(minutesModel({}), DEFAULT_MINUTES_MODEL);
  assert.equal(minutesModel({ MEETING_MINUTES_MODEL: "  " }), DEFAULT_MINUTES_MODEL);
  assert.equal(minutesModel({ MEETING_MINUTES_MODEL: "claude-opus-5-5" }), "claude-opus-5-5");
});

test("thiếu ANTHROPIC_API_KEY → 'Chưa cấu hình dịch vụ chép lời / AI', không gọi mạng", async () => {
  let called = false;
  const ai = claudeMinutesAi({ env: {}, fetchImpl: (async () => ((called = true), new Response())) as typeof fetch });
  await assert.rejects(ai.complete({ system: "s", user: "u" }), (err) => err instanceof MeetingStepError && err.reason === MEETING_ERRORS.notConfigured);
  assert.equal(called, false);
});

test("gọi Messages API đúng header / model, ghép phần chữ trả về", async () => {
  let seen: { url: string; init: RequestInit } | null = null;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    seen = { url, init };
    return Response.json({ content: [{ type: "text", text: '{"summary":' }, { type: "text", text: '"ok"}' }] });
  }) as unknown as typeof fetch;
  const ai = claudeMinutesAi({ env: { ANTHROPIC_API_KEY: FAKE_KEY, MEETING_MINUTES_MODEL: "claude-x" }, fetchImpl });
  assert.equal(await ai.complete({ system: "hệ thống", user: "bản chép lời" }), '{"summary":"ok"}');
  assert.ok(seen);
  const { url, init } = seen as { url: string; init: RequestInit };
  assert.equal(url, ANTHROPIC_MESSAGES_URL);
  const headers = init.headers as Record<string, string>;
  assert.equal(headers["x-api-key"], FAKE_KEY);
  assert.ok(headers["anthropic-version"]);
  const body = JSON.parse(String(init.body));
  assert.equal(body.model, "claude-x");
  assert.equal(body.system, "hệ thống");
  assert.deepEqual(body.messages, [{ role: "user", content: "bản chép lời" }]);
});

test("dịch vụ trả lỗi / rớt mạng / trả rỗng → 'Dịch vụ AI đang lỗi', log không lộ key", async () => {
  const cases: (() => Promise<Response>)[] = [
    async () => new Response('{"error":"overloaded"}', { status: 529 }),
    async () => {
      throw new TypeError("fetch failed");
    },
    async () => Response.json({ content: [] }),
  ];
  for (const impl of cases) {
    const ai = claudeMinutesAi({ env: { ANTHROPIC_API_KEY: FAKE_KEY }, fetchImpl: impl as unknown as typeof fetch });
    await quiet(() =>
      assert.rejects(ai.complete({ system: "s", user: "u" }), (err) => {
        assert.ok(err instanceof MeetingStepError);
        assert.equal(err.reason, MEETING_ERRORS.summarizeFailed);
        assert.ok(!err.message.includes(FAKE_KEY));
        return true;
      }),
    );
  }
});
