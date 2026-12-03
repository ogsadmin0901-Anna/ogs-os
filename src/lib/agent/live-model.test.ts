import { test } from "node:test";
import assert from "node:assert/strict";
import { AI_STATE_LIST } from "./pipeline";
import {
  directReplyWait,
  clockLabel,
  columnOf,
  durationLabel,
  elapsedLabel,
  estimateStep,
  ETA_MIN_SAMPLES,
  ETA_WINDOW_MS,
  etaView,
  isStuck,
  laneState,
  median,
  parseOutcome,
  PIPELINE_COLUMNS,
  plainOf,
  queuePlaceOf,
  skippedStages,
  stageIndex,
  stageLabel,
  STAGES,
  stateSince,
  STATE_PLAIN,
  vnTodayStart,
  type UsageSample,
} from "./live-model";

const NOW = new Date("2026-11-17T05:00:00.000Z"); // 12:00 giờ VN
const ago = (ms: number) => new Date(NOW.getTime() - ms);

test("laneState: không có dòng → unknown; quá 5 phút → offline; còn lại theo state", () => {
  assert.equal(laneState(null, NOW), "unknown");
  assert.equal(laneState({ state: "working", updatedAt: ago(4 * 60_000) }, NOW), "working");
  assert.equal(laneState({ state: "paused", updatedAt: ago(5 * 60_000) }, NOW), "paused");
  assert.equal(laneState({ state: "working", updatedAt: ago(5 * 60_000 + 1) }, NOW), "offline");
  assert.equal(laneState({ state: "lạ", updatedAt: NOW }, NOW), "unknown");
  assert.equal(laneState({ state: "idle", updatedAt: NOW.toISOString() }, NOW), "idle");
});

test("elapsedLabel: phút / giờ / ngày tiếng Việt", () => {
  assert.equal(elapsedLabel(ago(30_000), NOW), "vừa xong");
  assert.equal(elapsedLabel(ago(12 * 60_000), NOW), "12 phút");
  assert.equal(elapsedLabel(ago(2 * 3_600_000), NOW), "2 giờ");
  assert.equal(elapsedLabel(ago(2 * 3_600_000 + 5 * 60_000), NOW), "2 giờ 5 phút");
  assert.equal(elapsedLabel(ago(3 * 86_400_000), NOW), "3 ngày");
  assert.equal(elapsedLabel(new Date(NOW.getTime() + 60_000), NOW), "vừa xong");
});

test("clockLabel: giờ VN, khác ngày thì thêm ngày/tháng", () => {
  assert.equal(clockLabel("2026-11-17T05:51:00.000Z", NOW), "12:51");
  assert.equal(clockLabel("2026-11-17T17:30:00.000Z", NOW), "00:30 18/11");
});

test("vnTodayStart: 00:00 giờ VN", () => {
  assert.equal(vnTodayStart(NOW).toISOString(), "2026-11-16T17:00:00.000Z");
  assert.equal(vnTodayStart(new Date("2026-11-17T17:30:00.000Z")).toISOString(), "2026-11-17T17:00:00.000Z");
});

test("plainOf: thẻ Đang code của việc gộp hỏng (CẦN CẬP NHẬT NHÁNH) ghi 'Đang giải xung đột khi gộp'", () => {
  const mergeBack = "🤖 DEV-AI · CẦN CẬP NHẬT NHÁNH · EXC-12\n\n- a/b: PR #7 xung đột với nhánh dev `develop`";
  assert.equal(plainOf("ai:dang-code", mergeBack), "Đang giải xung đột khi gộp");
  assert.equal(columnOf("ai:dang-code"), "code");
  assert.equal(plainOf("ai:dang-code"), STATE_PLAIN["ai:dang-code"]);
  assert.equal(plainOf("ai:dang-code", "🤖 DEV-AI · ĐÃ SỬA · EXC-12"), STATE_PLAIN["ai:dang-code"]);
  assert.equal(plainOf("ai:cho-review", mergeBack), STATE_PLAIN["ai:cho-review"]);
});

test("columnOf: mọi trạng thái AI có cột; Cần người đứng đầu", () => {
  const keys = PIPELINE_COLUMNS.map((c) => c.key) as string[];
  for (const s of AI_STATE_LIST) {
    assert.ok(keys.includes(columnOf(s)), s);
    assert.ok(STATE_PLAIN[s], s);
  }
  assert.equal(PIPELINE_COLUMNS[0].key, "needs-human");
  assert.equal(columnOf("ai:can-nguoi"), "needs-human");
  assert.equal(columnOf("ai:cho-duyet-code"), "approve");
  assert.equal(columnOf("ai:xong"), "done");
  assert.equal(columnOf("ai:cho-test"), "tester");
});

test("isStuck: quá 2 giờ → có thể kẹt, trừ Xong / Cần người", () => {
  assert.equal(isStuck(ago(2 * 3_600_000 + 1), "code", NOW), true);
  assert.equal(isStuck(ago(3_600_000), "code", NOW), false);
  assert.equal(isStuck(ago(5 * 3_600_000), "done", NOW), false);
  assert.equal(isStuck(ago(5 * 3_600_000), "needs-human", NOW), false);
});

test("stateSince: dòng lịch sử mới nhất khớp trạng thái → lúc đó; không thì updatedAt", () => {
  const updated = ago(60_000);
  const at = ago(3_600_000);
  assert.equal(stateSince([{ newValue: "ai:can-nguoi", createdAt: at }], "ai:can-nguoi", updated), at);
  assert.equal(stateSince([{ newValue: "ai:dang-code", createdAt: at }], "ai:cho-review", updated), updated);
  assert.equal(stateSince([], "ai:cho-review", updated), updated);
});

test("stageIndex: thứ tự dây chuyền, Cần người → null", () => {
  assert.equal(stageIndex("ai:dang-phan-tich"), 0);
  assert.equal(stageIndex("ai:dang-code"), 1);
  assert.equal(stageIndex("ai:cho-kiem-thu"), 4);
  assert.equal(stageIndex("ai:xong"), 7);
  assert.equal(stageIndex("ai:can-nguoi"), null);
  assert.equal(stageIndex(null), null);
});

test("queuePlaceOf: chưa làm / đang làm / đang đợi + lý do; xong → null", () => {
  assert.deepEqual(queuePlaceOf(null), { group: "todo" });
  assert.deepEqual(queuePlaceOf("ai:spec-san-sang"), { group: "todo" });
  assert.deepEqual(queuePlaceOf("ai:dang-code"), { group: "doing" });
  assert.deepEqual(queuePlaceOf("ai:dev-cho-tra-loi"), { group: "waiting", reason: "Đợi PO trả lời", tone: "wait" });
  assert.equal(queuePlaceOf("ai:cho-uiux")?.reason, "Đang qua kiểm");
  assert.equal(queuePlaceOf("ai:cho-duyet-code")?.reason, "Đợi người duyệt code");
  assert.deepEqual(queuePlaceOf("ai:can-nguoi"), { group: "waiting", reason: "Cần người", tone: "alert" });
  assert.equal(queuePlaceOf("ai:xong"), null);
});

test("parseOutcome: dòng đầu bình luận bot → kết quả", () => {
  assert.deepEqual(parseOutcome("🤖 DEV-AI · HOÀN THÀNH · APP-12\nPR: …"), { kind: "done", label: "Làm xong", code: "APP-12" });
  assert.deepEqual(parseOutcome("🤖 REVIEW-AI · TRẢ VỀ — thiếu test cho múi giờ."), { kind: "returned", label: "Trả về để sửa", code: null });
  assert.equal(parseOutcome("🤖 TEST-AI · CẦN NGƯỜI · APP-319\nLý do")?.kind, "needs-human");
  assert.equal(parseOutcome("🤖 TEST-AI · ĐẠT · exc-9")?.code, "EXC-9");
  assert.equal(parseOutcome("🤖 DEV-AI · CÂU HỎI · APP-1"), null);
  assert.equal(parseOutcome("🤖 AI · ĐÃ NHẬN · APP-1"), null);
  assert.equal(parseOutcome("Người viết · HOÀN THÀNH"), null);
  assert.equal(parseOutcome(""), null);
});

// ---------- Ước lượng thời gian bước đang chạy ----------

const run = (over: Partial<UsageSample> = {}): UsageSample => ({
  agentName: "dev-1",
  role: "dev",
  step: "code-new",
  durationMs: 10 * 60_000,
  ok: true,
  createdAt: ago(60 * 60_000),
  ...over,
});

test("median: lẻ lấy giữa, chẵn lấy trung bình 2 số giữa, rỗng → null", () => {
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([]), null);
});

test("estimateStep: đủ 3 mẫu của chính bản chạy → trung vị của bản chạy đó", () => {
  const runs = [run({ durationMs: 8 * 60_000 }), run({ durationMs: 12 * 60_000 }), run({ durationMs: 30 * 60_000 }), run({ agentName: "dev-2", durationMs: 99 * 60_000 })];
  assert.deepEqual(estimateStep(runs, { agentName: "dev-1", role: "dev", step: "code-new" }, NOW), { typicalMs: 12 * 60_000, samples: 3 });
});

test("estimateStep: bản chạy chưa đủ mẫu → lấy cùng vai (mọi bản chạy)", () => {
  const runs = [run(), run({ agentName: "dev-2", durationMs: 20 * 60_000 }), run({ agentName: "dev-2", durationMs: 30 * 60_000 })];
  assert.deepEqual(estimateStep(runs, { agentName: "dev-1", role: "dev", step: "code-new" }, NOW), { typicalMs: 20 * 60_000, samples: 3 });
});

test("estimateStep: bỏ lượt lỗi, khác bước, quá 14 ngày, khác vai; dưới 3 mẫu → chưa đủ dữ liệu", () => {
  const runs = [
    run(),
    run(),
    run({ ok: false }),
    run({ step: "review" }),
    run({ createdAt: ago(ETA_WINDOW_MS + 60_000) }),
    run({ agentName: "tester", role: "tester" }),
  ];
  const eta = estimateStep(runs, { agentName: "dev-1", role: "dev", step: "code-new" }, NOW);
  assert.equal(eta.typicalMs, null);
  assert.equal(eta.samples, 2);
  assert.equal(ETA_MIN_SAMPLES, 3);
  assert.equal(estimateStep(runs, { agentName: "x", role: null, step: "code-new" }, NOW).typicalMs, null);
});

test("etaView: dự kiến xong / lâu hơn thường lệ / chưa đủ dữ liệu", () => {
  const eta = { typicalMs: 12 * 60_000, samples: 5 };
  assert.deepEqual(etaView(eta, ago(5 * 60_000), NOW), { kind: "estimate", text: "thường ~12 phút · dự kiến xong ~12:07" });
  assert.deepEqual(etaView(eta, ago(20 * 60_000), NOW), { kind: "late", text: "đang lâu hơn thường lệ (~12 phút)" });
  assert.deepEqual(etaView({ typicalMs: null, samples: 1 }, ago(1000), NOW), { kind: "none", text: "chưa đủ dữ liệu để ước lượng" });
});

test("durationLabel + stageLabel: chữ có tên bước, không bao giờ chỉ '4/8'", () => {
  assert.equal(durationLabel(20_000), "~1 phút");
  assert.equal(durationLabel(65 * 60_000), "~1 giờ 5 phút");
  assert.equal(durationLabel(120 * 60_000), "~2 giờ");
  assert.equal(stageLabel(3), "Bước 4/8 · UI/UX");
  assert.equal(stageLabel(0), "Bước 1/8 · Spec (PO phân tích)");
  assert.deepEqual([...STAGES], ["Spec (PO phân tích)", "Code", "Review", "UI/UX", "Tester", "Chờ duyệt code", "Gộp", "Xong"]);
});

test("directReplyWait: bot đã trả lời việc giao thẳng, chưa có người nói thêm → Đang đợi người", () => {
  const ack = { byAssignee: true, isBot: true, text: "🤖 AI · ĐÃ NHẬN · EXC-1 · MARKETING-AI đang làm" };
  const result = { byAssignee: true, isBot: true, text: "🤖 MARKETING-AI · KẾT QUẢ · EXC-1\nnội dung" };
  const ask = { byAssignee: true, isBot: true, text: "🤖 MARKETING-AI · CẦN THÊM THÔNG TIN · EXC-1\ncần số liệu" };
  const human = { byAssignee: false, isBot: false, text: "làm tiếp với số này" };
  assert.deepEqual(directReplyWait([ack, result]), { group: "waiting", reason: "Chờ người xem kết quả", tone: "wait" });
  assert.deepEqual(directReplyWait([ask]), { group: "waiting", reason: "Chờ người bổ sung thông tin", tone: "wait" });
  assert.equal(directReplyWait([human, result]), null);
  assert.equal(directReplyWait([]), null);
});

test("skippedStages: chỉ bước đã chọn rõ Bỏ qua (UI/UX = 3, Tester = 4)", () => {
  assert.deepEqual(skippedStages({ runUiux: null, runTester: null }), []);
  assert.deepEqual(skippedStages({ runUiux: true, runTester: true }), []);
  assert.deepEqual(skippedStages({ runUiux: false, runTester: null }), [3]);
  assert.deepEqual(skippedStages({ runUiux: null, runTester: false }), [4]);
  assert.deepEqual(skippedStages({ runUiux: false, runTester: false }), [3, 4]);
});
