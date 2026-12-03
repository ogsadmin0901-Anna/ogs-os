import { test } from "node:test";
import assert from "node:assert/strict";
import { AI_STATE_LIST } from "./agent/pipeline";
import { WORK_STAGE_META, collectWorkStages, isWorkStageKey, releaseFlags, workStage, workStageOf } from "./work-stage-model";

const open = (aiState: string | null, status = "IN_PROGRESS", releasePending = false, released = false) =>
  workStage({ status, aiState, releasePending, released });

test("việc thường (không nhãn ai:*) / nhãn lạ → không có giai đoạn", () => {
  assert.equal(open(null), null);
  assert.equal(open(undefined as unknown as null), null);
  assert.equal(open("ai:khong-co"), null);
  assert.equal(open("", "TODO"), null);
});

test("mỗi nhãn ai:* (trừ ai:xong) → đúng giai đoạn của bảng thiết kế", () => {
  const expected: Record<string, string> = {
    "ai:moi": "Hàng chờ",
    "ai:spec-san-sang": "Hàng chờ",
    "ai:dang-phan-tich": "Đang viết yêu cầu",
    "ai:cho-duyet-spec": "Đang viết yêu cầu",
    "ai:cho-lam-ro": "Chờ làm rõ",
    "ai:dev-cho-tra-loi": "Chờ làm rõ",
    "ai:dang-code": "Đang làm",
    "ai:cho-review": "Chờ kiểm",
    "ai:cho-uiux": "Chờ kiểm",
    "ai:cho-kiem-thu": "Chờ kiểm",
    "ai:cho-test": "Chờ kiểm",
    "ai:cho-buoc-agent": "Chờ kiểm",
    "ai:cho-duyet-code": "Chờ duyệt",
    "ai:cho-nguoi": "Chờ duyệt",
    "ai:dang-gop": "Đang gộp code",
    "ai:can-nguoi": "Cần người",
  };
  for (const state of AI_STATE_LIST.filter((s) => s !== "ai:xong")) {
    for (const status of ["TODO", "IN_PROGRESS"]) {
      assert.equal(open(state, status)?.label, expected[state], `${state} × ${status}`);
    }
  }
});

test("ai:xong: còn repo chưa phát hành → Chờ phát hành (cam); phát hành hết → Đã phát hành; không có gì để phát hành → Xong", () => {
  assert.deepEqual(open("ai:xong", "IN_PROGRESS", true), { key: "release", label: "Chờ phát hành", tone: "orange" });
  assert.deepEqual(open("ai:xong", "DONE", false, true), { key: "released", label: "Đã phát hành", tone: "green" });
  assert.equal(open("ai:xong", "DONE", false, false)?.label, "Xong");
  // ai:xong mà chưa DONE vì lý do khác (Bug liên kết chưa đóng / checklist) → Xong (không phải chờ phát hành).
  assert.equal(open("ai:xong", "IN_PROGRESS", false, false)?.label, "Xong");
  // Người tự bấm Done khi còn chờ phát hành → status nói Done, giai đoạn không còn "Chờ phát hành".
  assert.equal(open("ai:xong", "DONE", true)?.label, "Xong");
});

test("việc DONE mà bước AI chưa xong (người tự đóng giữa chừng) → không hiện giai đoạn", () => {
  assert.equal(open("ai:dang-code", "DONE"), null);
  assert.equal(open("ai:dang-gop", "DONE"), null);
});

test("nhãn không lộ ai:* và tone đúng nhóm", () => {
  for (const meta of Object.values(WORK_STAGE_META)) assert.ok(!meta.label.includes("ai:"));
  assert.equal(open("ai:can-nguoi")?.tone, "red");
  assert.equal(open("ai:dang-code")?.tone, "blue");
  assert.equal(open("ai:cho-review")?.tone, "purple");
  assert.equal(open("ai:moi", "TODO")?.tone, "gray");
});

test("releaseFlags: không lần gộp → không chờ, chưa phát hành; còn 1 lần chưa phát hành → chờ", () => {
  assert.deepEqual(releaseFlags([]), { releasePending: false, released: false });
  assert.deepEqual(releaseFlags([{ releasedAt: new Date() }, { releasedAt: null }]), { releasePending: true, released: false });
  assert.deepEqual(releaseFlags([{ releasedAt: new Date() }, { releasedAt: "2026-11-20T00:00:00Z" }]), { releasePending: false, released: true });
});

test("isWorkStageKey", () => {
  assert.ok(isWorkStageKey("release"));
  assert.ok(!isWorkStageKey("ai:xong"));
});

test("workStageOf: đọc nhãn ai:* + lần gộp của dòng việc, tooltip = bước AI chi tiết", () => {
  const view = workStageOf({ status: "IN_PROGRESS", labelNames: ["bug", "ai:xong"], merges: [{ releasedAt: null }] });
  assert.equal(view?.label, "Chờ phát hành");
  assert.ok(view?.hint && !view.hint.includes("ai:"));
  assert.equal(workStageOf({ status: "DONE", labelNames: ["ai:xong"], merges: [{ releasedAt: new Date() }] })?.label, "Đã phát hành");
  assert.equal(workStageOf({ status: "TODO", labelNames: ["bug"], merges: [] }), null);
});

test("collectWorkStages: giai đoạn có trong danh sách, đúng thứ tự, bỏ việc thường", () => {
  const items = [{ workStage: { key: "release" } }, { workStage: null }, { workStage: { key: "doing" } }, {}, { workStage: { key: "release" } }];
  assert.deepEqual(collectWorkStages(items), [{ key: "doing", label: "Đang làm" }, { key: "release", label: "Chờ phát hành" }]);
});
