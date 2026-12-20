import { test } from "node:test";
import assert from "node:assert/strict";
import { runMeetingPipeline, type PipelinePatch, type PipelineRecording, type PipelineStore } from "./pipeline";
import { MINUTES_SECTIONS } from "./prompt-model";
import { MEETING_ERRORS, MeetingStepError, retryStep, type MeetingStatus } from "./status-model";
import type { MinutesAi, Transcriber } from "./services";

// Pipeline với kho / Soniox / Claude GIẢ (AC2, AC4): đi đúng UPLOADED → TRANSCRIBING → SUMMARIZING → DONE, lỗi → FAILED + lý do,
// "Xử lý lại" chạy lại đúng bước bị lỗi.

const AI_JSON = JSON.stringify({
  summary: "Chốt phạm vi sprint.",
  decisions: ["Làm web trước"],
  actionItems: [{ task: "Viết spec mobile", owner: "Bình", due: "25/12" }],
  openIssues: ["Chọn dịch vụ chép lời dự phòng"],
});

function fakeStore(initial: Partial<PipelineRecording> = {}) {
  const rec: PipelineRecording = {
    id: "rec1",
    status: "UPLOADED",
    spaceId: "space1",
    projectId: null,
    startedById: "u1",
    audioKey: "meeting-recordings/rec1/1700000000000-0123456789abcdef0123456789abcdef.webm",
    transcript: null,
    meeting: {
      title: "Họp sprint",
      startAt: new Date("2026-12-21T02:00:00Z"),
      endAt: new Date("2026-12-21T03:00:00Z"),
      participants: ["Thiên An", "Bình"],
      recordedBy: "Thiên An",
      durationSec: 1800,
    },
    ...initial,
  };
  const history: MeetingStatus[] = [rec.status];
  const saved: { markdown: string; summary: string }[] = [];
  let minutesMd: string | undefined;
  let memoryFileId: string | undefined;
  let error: string | null | undefined;
  const store: PipelineStore = {
    async load() {
      return { ...rec };
    },
    async move(_id, from, patch: PipelinePatch) {
      if (rec.status !== from) return false;
      rec.status = patch.status;
      if (patch.transcript !== undefined) rec.transcript = patch.transcript;
      if (patch.minutesMd !== undefined) minutesMd = patch.minutesMd;
      if (patch.memoryFileId !== undefined) memoryFileId = patch.memoryFileId;
      if (patch.error !== undefined) error = patch.error;
      history.push(patch.status);
      return true;
    },
    async audioUrl(key) {
      return `https://r2.example/${key}?signed`;
    },
    async saveMinutes(_rec, markdown, summary) {
      saved.push({ markdown, summary });
      return "file1";
    },
  };
  return {
    store,
    rec,
    history,
    saved,
    get minutesMd() {
      return minutesMd;
    },
    get memoryFileId() {
      return memoryFileId;
    },
    get error() {
      return error;
    },
  };
}

function fakeTranscriber(result: string | Error) {
  const calls: { audioUrl: string; referenceId: string }[] = [];
  const transcriber: Transcriber = {
    async transcribe(input) {
      calls.push(input);
      if (result instanceof Error) throw result;
      return result;
    },
  };
  return { transcriber, calls };
}

function fakeAi(result: string | Error) {
  const calls: { system: string; user: string }[] = [];
  const ai: MinutesAi = {
    async complete(input) {
      calls.push(input);
      if (result instanceof Error) throw result;
      return result;
    },
  };
  return { ai, calls };
}

test("AC2: tải xong → chép lời → viết biên bản → DONE, lưu Bộ nhớ đủ các mục", async () => {
  const s = fakeStore();
  const t = fakeTranscriber("Người 1: Chốt làm web trước.\nNgười 2: Tôi viết spec mobile trước 25/12.");
  const a = fakeAi(AI_JSON);
  const final = await runMeetingPipeline("rec1", { store: s.store, transcriber: t.transcriber, ai: a.ai });
  assert.equal(final, "DONE");
  assert.deepEqual(s.history, ["UPLOADED", "TRANSCRIBING", "SUMMARIZING", "DONE"]);
  assert.equal(t.calls.length, 1);
  assert.match(t.calls[0].audioUrl, /meeting-recordings\/rec1\//);
  assert.equal(a.calls.length, 1);
  assert.match(a.calls[0].user, /<transcript>[\s\S]*Chốt làm web trước[\s\S]*<\/transcript>/);
  assert.equal(s.saved.length, 1);
  for (const section of MINUTES_SECTIONS) assert.ok(s.saved[0].markdown.includes(`## ${section}`), section);
  assert.match(s.saved[0].markdown, /Viết spec mobile · Bình · 25\/12/);
  assert.equal(s.saved[0].summary, "Chốt phạm vi sprint.");
  assert.equal(s.memoryFileId, "file1");
  assert.equal(s.minutesMd, s.saved[0].markdown);
  assert.equal(s.error, null);
});

test("AC4: thiếu key chép lời → FAILED 'Chưa cấu hình…', không gọi Claude; Xử lý lại chạy lại bước chép lời", async () => {
  const s = fakeStore();
  const a = fakeAi(AI_JSON);
  const failed = await runMeetingPipeline("rec1", {
    store: s.store,
    transcriber: fakeTranscriber(new MeetingStepError(MEETING_ERRORS.notConfigured)).transcriber,
    ai: a.ai,
  });
  assert.equal(failed, "FAILED");
  assert.equal(s.error, MEETING_ERRORS.notConfigured);
  assert.equal(a.calls.length, 0);
  assert.equal(retryStep({ ...s.rec, updatedAt: new Date() }, new Date()), "TRANSCRIBING");

  // Xử lý lại: action đổi FAILED → TRANSCRIBING rồi chạy pipeline.
  assert.ok(await s.store.move("rec1", "FAILED", { status: "TRANSCRIBING", error: null }));
  const t = fakeTranscriber("Người 1: Nội dung họp.");
  assert.equal(await runMeetingPipeline("rec1", { store: s.store, transcriber: t.transcriber, ai: a.ai }), "DONE");
  assert.equal(t.calls.length, 1);
});

test("AC4: Claude lỗi → FAILED, giữ transcript; Xử lý lại chỉ viết biên bản (không chép lời lại)", async () => {
  const s = fakeStore();
  const first = await runMeetingPipeline("rec1", {
    store: s.store,
    transcriber: fakeTranscriber("Người 1: Chốt làm web.").transcriber,
    ai: fakeAi(new MeetingStepError(MEETING_ERRORS.summarizeFailed)).ai,
  });
  assert.equal(first, "FAILED");
  assert.equal(s.error, MEETING_ERRORS.summarizeFailed);
  assert.equal(s.rec.transcript, "Người 1: Chốt làm web.");
  assert.equal(retryStep({ ...s.rec, updatedAt: new Date() }, new Date()), "SUMMARIZING");

  assert.ok(await s.store.move("rec1", "FAILED", { status: "SUMMARIZING", error: null }));
  const t = fakeTranscriber(new Error("không được gọi"));
  const final = await runMeetingPipeline("rec1", { store: s.store, transcriber: t.transcriber, ai: fakeAi(AI_JSON).ai });
  assert.equal(final, "DONE");
  assert.equal(t.calls.length, 0);
  assert.deepEqual(s.history, ["UPLOADED", "TRANSCRIBING", "SUMMARIZING", "FAILED", "SUMMARIZING", "DONE"]);
});

test("transcript rỗng → FAILED 'Không nghe được nội dung', không gọi Claude", async () => {
  const s = fakeStore();
  const a = fakeAi(AI_JSON);
  const final = await runMeetingPipeline("rec1", { store: s.store, transcriber: fakeTranscriber("  ... ").transcriber, ai: a.ai });
  assert.equal(final, "FAILED");
  assert.equal(s.error, MEETING_ERRORS.emptyTranscript);
  assert.equal(a.calls.length, 0);
});

test("Claude trả sai mẫu → FAILED 'AI trả biên bản không đúng mẫu'", async () => {
  const s = fakeStore();
  const final = await runMeetingPipeline("rec1", {
    store: s.store,
    transcriber: fakeTranscriber("Người 1: Nội dung.").transcriber,
    ai: fakeAi("Xin lỗi, tôi không làm được").ai,
  });
  assert.equal(final, "FAILED");
  assert.equal(s.error, MEETING_ERRORS.badAiResult);
});

test("ghi Bộ nhớ lỗi bất ngờ → FAILED 'Không lưu được…' (không lộ chi tiết lỗi)", async () => {
  const s = fakeStore();
  s.store.saveMinutes = async () => {
    throw new Error("db down: password=secret");
  };
  const errors: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => void errors.push(args);
  try {
    const final = await runMeetingPipeline("rec1", {
      store: s.store,
      transcriber: fakeTranscriber("Người 1: Nội dung.").transcriber,
      ai: fakeAi(AI_JSON).ai,
    });
    assert.equal(final, "FAILED");
  } finally {
    console.error = original;
  }
  assert.equal(s.error, MEETING_ERRORS.memoryFailed);
  assert.ok(!String(s.error).includes("secret"));
});

test("lỗi lạ của dịch vụ → lý do chung, không lộ nội dung lỗi", async () => {
  const s = fakeStore();
  const original = console.error;
  console.error = () => undefined;
  try {
    await runMeetingPipeline("rec1", {
      store: s.store,
      transcriber: fakeTranscriber(new Error("Bearer sk-xxx")).transcriber,
      ai: fakeAi(AI_JSON).ai,
    });
  } finally {
    console.error = original;
  }
  assert.equal(s.error, MEETING_ERRORS.unknown);
});

test("lần ghi không ở trạng thái xử lý (RECORDING / DONE / CANCELED) → không chạy gì", async () => {
  for (const status of ["RECORDING", "DONE", "CANCELED", "FAILED"] as const) {
    const s = fakeStore({ status });
    const t = fakeTranscriber("x");
    assert.equal(await runMeetingPipeline("rec1", { store: s.store, transcriber: t.transcriber, ai: fakeAi(AI_JSON).ai }), null);
    assert.equal(t.calls.length, 0);
  }
});

test("lượt chạy trùng: lượt khác đã đổi trạng thái → dừng, không ghi đè", async () => {
  const s = fakeStore();
  const original = s.store.move;
  let first = true;
  s.store.move = async (id, from, patch) => {
    if (first && from === "UPLOADED") {
      first = false;
      return false;
    }
    return original(id, from, patch);
  };
  const t = fakeTranscriber("x");
  assert.equal(await runMeetingPipeline("rec1", { store: s.store, transcriber: t.transcriber, ai: fakeAi(AI_JSON).ai }), null);
  assert.equal(t.calls.length, 0);
});
