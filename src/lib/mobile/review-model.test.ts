import { test } from "node:test";
import assert from "node:assert/strict";
import type { CodeReviewView } from "@/lib/agent/code-review-view";
import type { HumanStepView } from "@/lib/agent/human-step-model";
import { MERGE_CONFLICT_NOTICE } from "@/lib/agent/pipeline-chip";
import { MobileApiError } from "./api-error";
import {
  REVIEW_NOTE_MAX,
  parseHumanStepComplete,
  parseHumanStepReturn,
  parseReviewNote,
  toMobileCodeReview,
  toMobileHumanStep,
} from "./review-model";

const AT = "2026-11-20T02:00:00.000Z";

function view(over: Partial<CodeReviewView> = {}): CodeReviewView {
  return {
    state: "ai:cho-duyet-code",
    canApprove: true,
    mergeConflict: null,
    prs: [{ repo: "arena/web", url: "https://github.com/arena/web/pull/12" }],
    checks: [
      { role: "review", text: "🤖 REVIEW-AI · ĐẠT · KEY-1\nCode gọn, đủ test.", at: AT },
      { role: "tester", text: "🤖 TEST-AI · TRẢ VỀ · KEY-1", at: AT },
    ],
    stepChecks: [{ role: "uiux", title: "Marketing duyệt", text: "🤖 UIUX-AI · “Marketing duyệt” · KHÁC · KEY-1\nghi chú", at: AT }],
    images: [
      { url: "https://cdn/a.png", name: "a.png", byBot: true, botRole: "uiux" },
      { url: "https://cdn/b.png", name: "b.png", byBot: true, botRole: "tester" },
      { url: "https://cdn/c.png", name: "c.png", byBot: true, botRole: null },
      { url: "https://cdn/d.png", name: "d.png", byBot: false, botRole: null },
    ],
    untested: ["Đăng nhập bằng Google"],
    ...over,
  };
}

function step(over: Partial<HumanStepView> = {}): HumanStepView {
  return {
    stepId: "c_ab12",
    title: "Người test tay",
    instructions: "Test trên iPhone",
    doerName: "Bình",
    designatedUnavailable: false,
    since: AT,
    canAct: true,
    canReturnToDev: true,
    prs: [],
    ...over,
  };
}

test("chờ duyệt: phase waiting, 3 dòng kiểm dựng sẵn theo thứ tự + bước tự thêm, nút duyệt / góp ý", () => {
  const m = toMobileCodeReview(view());
  assert.ok(m);
  assert.equal(m.phase, "waiting");
  assert.equal(m.title, "Duyệt code");
  assert.deepEqual(m.actions, ["approve", "changes"]);
  assert.equal(m.canApprove, true);
  assert.equal(m.noteMax, REVIEW_NOTE_MAX);
  assert.deepEqual(
    m.checks.map((c) => [c.key, c.label, c.result, c.resultText, c.detail]),
    [
      ["review", "Review code", "pass", "Đạt", "Code gọn, đủ test."],
      ["uiux", "Giao diện (UI/UX)", "pending", "Chưa có", null],
      ["tester", "Kiểm thử", "returned", "Trả về Dev", null],
      ["step:Marketing duyệt", "Marketing duyệt", "other", "KHÁC", "ghi chú"],
    ],
  );
  assert.deepEqual(m.untested, ["Đăng nhập bằng Google"]);
  assert.equal(m.mergeConflict, null);
});

test("ảnh chia nhóm theo người chụp", () => {
  const m = toMobileCodeReview(view());
  assert.deepEqual(m?.images.map((i) => i.group), ["uiux", "tester", "bot", "attached"]);
});

test("đang gộp: không nút; đã gộp: tiêu đề Code đã gộp + nút yêu cầu sửa tiếp; tiêu chí chưa test chỉ hiện lúc chờ duyệt", () => {
  const merging = toMobileCodeReview(view({ state: "ai:dang-gop" }));
  assert.equal(merging?.phase, "merging");
  assert.deepEqual(merging?.actions, []);
  assert.equal(merging?.untested, null);
  const merged = toMobileCodeReview(view({ state: "ai:xong" }));
  assert.equal(merged?.phase, "merged");
  assert.equal(merged?.title, "Code đã gộp");
  assert.deepEqual(merged?.actions, ["follow-up"]);
});

test("gộp hỏng: phase conflict, thông báo + lý do, ẩn kết quả kiểm / ảnh, không nút", () => {
  const m = toMobileCodeReview(view({ state: "ai:dang-code", mergeConflict: { details: ["src/a.ts"] } }));
  assert.equal(m?.phase, "conflict");
  assert.deepEqual(m?.mergeConflict, { notice: MERGE_CONFLICT_NOTICE, details: ["src/a.ts"] });
  assert.deepEqual(m?.checks, []);
  assert.deepEqual(m?.images, []);
  assert.deepEqual(m?.actions, []);
});

test("đang code không gộp hỏng → không có khối", () => {
  assert.equal(toMobileCodeReview(view({ state: "ai:dang-code" })), null);
});

test("bước người: lựa chọn trả lại theo quy trình, giữ quyền / người làm", () => {
  const m = toMobileHumanStep(step({ canReturnToDev: false, instructions: "  " }));
  assert.equal(m.stepId, "c_ab12");
  assert.equal(m.instructions, null);
  assert.deepEqual(m.returnOptions, [
    { to: "dev", label: "Dev sửa code", enabled: false },
    { to: "po", label: "PO sửa lại yêu cầu", enabled: true },
  ]);
  assert.equal(m.canAct, true);
  assert.equal(m.doerName, "Bình");
});

test("parseReviewNote: bắt buộc, cắt khoảng trắng, giới hạn độ dài → 400", () => {
  assert.equal(parseReviewNote({ note: "  sửa nút  " }), "sửa nút");
  for (const body of [{}, { note: "  " }, { note: 3 }, { note: "x".repeat(REVIEW_NOTE_MAX + 1) }]) {
    assert.throws(() => parseReviewNote(body), (err: unknown) => err instanceof MobileApiError && err.status === 400);
  }
});

test("parseHumanStepComplete: step bắt buộc, note tuỳ chọn", () => {
  assert.deepEqual(parseHumanStepComplete({ step: "c_ab12" }), { step: "c_ab12", note: null });
  assert.deepEqual(parseHumanStepComplete({ step: "c_ab12", note: " ok " }), { step: "c_ab12", note: "ok" });
  assert.deepEqual(parseHumanStepComplete({ step: "c_ab12", note: "  " }), { step: "c_ab12", note: null });
  assert.throws(() => parseHumanStepComplete({}), MobileApiError);
  assert.throws(() => parseHumanStepComplete({ step: "c_ab12", note: 1 }), MobileApiError);
});

test("parseHumanStepReturn: to dev | po, note bắt buộc", () => {
  assert.deepEqual(parseHumanStepReturn({ step: "c_ab12", to: "po", note: "sai yêu cầu" }), { step: "c_ab12", to: "po", note: "sai yêu cầu" });
  assert.throws(() => parseHumanStepReturn({ step: "c_ab12", to: "qa", note: "x" }), /Chọn trả lại cho Dev hoặc PO/);
  assert.throws(() => parseHumanStepReturn({ step: "c_ab12", to: "dev", note: " " }), /Ghi rõ cần sửa gì/);
});
