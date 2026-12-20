import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildMinutesUserPrompt,
  clipTranscript,
  isEmptyTranscript,
  minutesFileName,
  MINUTES_SECTIONS,
  parseMinutesResult,
  renderMinutesMarkdown,
  transcriptFromTokens,
  type MeetingInfo,
} from "./prompt-model";
import { MEETING_ERRORS, MeetingStepError } from "./status-model";

// Họp 09:00–10:00 giờ VN ngày 21/12/2026 (= 02:00–03:00 UTC).
const info: MeetingInfo = {
  title: "Họp sprint OGS",
  startAt: new Date("2026-12-21T02:00:00Z"),
  endAt: new Date("2026-12-21T03:00:00Z"),
  participants: ["Thiên An", "Bình"],
  recordedBy: "Thiên An",
  durationSec: 2700,
};

test("ghép mẩu chữ Soniox thành lượt nói theo người", () => {
  const text = transcriptFromTokens([
    { text: "Xin", speaker: "1" },
    { text: " chào", speaker: "1" },
    { text: " Chốt", speaker: "2" },
    { text: " làm", speaker: "2" },
    { text: " Ok", speaker: "1" },
  ]);
  assert.equal(text, "Người 1: Xin chào\nNgười 2: Chốt làm\nNgười 1: Ok");
  assert.equal(transcriptFromTokens([{ text: "Một" }, { text: " hai" }]), "Một hai");
  assert.equal(transcriptFromTokens([]), "");
});

test("bản chép lời rỗng / chỉ dấu câu = không nghe được nội dung", () => {
  assert.ok(isEmptyTranscript(""));
  assert.ok(isEmptyTranscript(null));
  assert.ok(isEmptyTranscript("  ... \n"));
  assert.ok(!isEmptyTranscript("Người 1: a"));
});

test("prompt có thông tin họp + bản chép lời; bản quá dài giữ đầu + cuối", () => {
  const prompt = buildMinutesUserPrompt(info, "Người 1: chốt giao Bình làm báo cáo");
  assert.match(prompt, /Cuộc họp: Họp sprint OGS/);
  assert.match(prompt, /Người tham gia: Thiên An, Bình/);
  assert.match(prompt, /<transcript>\nNgười 1: chốt giao Bình làm báo cáo\n<\/transcript>/);
  const long = "a".repeat(500) + "b".repeat(500);
  const clipped = clipTranscript(long, 300);
  assert.ok(clipped.length <= 300);
  assert.ok(clipped.startsWith("aaa") && clipped.endsWith("bbb"));
});

test("đọc JSON Claude trả (có ```json, chữ thừa, giá trị null)", () => {
  const raw = [
    "Đây là biên bản:",
    "```json",
    JSON.stringify({
      summary: "Chốt kế hoạch sprint.",
      decisions: ["Phát hành thứ 6"],
      actionItems: [{ task: "Viết báo cáo", owner: "Bình", due: "25/12" }, { task: "Gửi khách", owner: null, due: "null" }, "Họp lại"],
      openIssues: [],
    }),
    "```",
  ].join("\n");
  const content = parseMinutesResult(raw);
  assert.equal(content.summary, "Chốt kế hoạch sprint.");
  assert.deepEqual(content.decisions, ["Phát hành thứ 6"]);
  assert.deepEqual(content.actionItems, [
    { task: "Viết báo cáo", owner: "Bình", due: "25/12" },
    { task: "Gửi khách", owner: null, due: null },
    { task: "Họp lại", owner: null, due: null },
  ]);
  assert.deepEqual(content.openIssues, []);
});

test("kết quả Claude sai mẫu → lỗi badAiResult", () => {
  for (const raw of ["không có JSON", "{oops", "[1,2]", '{"summary": "", "decisions": []}']) {
    assert.throws(
      () => parseMinutesResult(raw),
      (err: unknown) => err instanceof MeetingStepError && err.reason === MEETING_ERRORS.badAiResult,
      raw,
    );
  }
});

test("biên bản Markdown đủ 5 mục ở phần 7 + thông tin cuộc họp", () => {
  const md = renderMinutesMarkdown(info, {
    summary: "Chốt kế hoạch.",
    decisions: ["Phát hành thứ 6"],
    actionItems: [{ task: "Viết báo cáo", owner: "Bình", due: "25/12" }, { task: "Gửi khách", owner: null, due: null }],
    openIssues: [],
  });
  for (const section of MINUTES_SECTIONS) assert.match(md, new RegExp(`^## ${section}$`, "m"), section);
  assert.match(md, /^# Biên bản họp: Họp sprint OGS$/m);
  assert.match(md, /\*\*Thời gian:\*\* .*09:00 – 10:00/);
  assert.match(md, /\*\*Người tham gia:\*\* Thiên An, Bình/);
  assert.match(md, /\*\*Thời lượng ghi:\*\* 45 phút/);
  assert.match(md, /^- \[ \] Viết báo cáo · Bình · 25\/12$/m);
  assert.match(md, /^- \[ \] Gửi khách · chưa rõ người làm · chưa rõ hạn$/m);
  // Mục rỗng vẫn có tiêu đề + "Không có".
  assert.match(md, /## Còn treo\n_Không có._/);
});

test("tên file biên bản theo ngày giờ VN", () => {
  assert.equal(minutesFileName("Họp sprint OGS", info.startAt), "Biên bản 2026-12-21 09h00 - Họp sprint OGS.md");
  assert.equal(minutesFileName("a/b", info.startAt), "Biên bản 2026-12-21 09h00 - a-b.md");
});
