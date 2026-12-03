import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BULK_DELETE_MAX,
  bulkDeleteLimitMessage,
  bulkDeleteMessage,
  isActiveAiLabel,
  isActiveAiState,
  partitionBulkDelete,
  type BulkDeleteCandidate,
  type BulkDeletePermissions,
} from "./work-item-bulk-delete-model";
import { BACKLOG_IDS_MAX } from "./backlog-limits";

const item = (id: string, over: Partial<BulkDeleteCandidate> = {}): BulkDeleteCandidate => ({
  id, isEpic: false, isOwn: false, inPipeline: false, ...over,
});
const ANY: BulkDeletePermissions = { canDeleteAny: true, canDeleteOwn: true };
const OWN: BulkDeletePermissions = { canDeleteAny: false, canDeleteOwn: true };
const NONE: BulkDeletePermissions = { canDeleteAny: false, canDeleteOwn: false };

test("partitionBulkDelete: có quyền xoá việc của người khác → xoá được hết", () => {
  const r = partitionBulkDelete(["a", "b", "c"], [item("a"), item("b"), item("c", { isOwn: true })], () => ANY);
  assert.deepEqual(r.deletable, ["a", "b", "c"]);
  assert.deepEqual(r.skipped, []);
});

test("partitionBulkDelete: chỉ có quyền của mình → việc của người khác bị bỏ qua (AC3)", () => {
  const own = ["o1", "o2", "o3", "o4", "o5"].map((id) => item(id, { isOwn: true }));
  const r = partitionBulkDelete([...own.map((c) => c.id), "x1", "x2"], [...own, item("x1"), item("x2")], () => OWN);
  assert.deepEqual(r.deletable, ["o1", "o2", "o3", "o4", "o5"]);
  assert.deepEqual(r.skipped, [{ id: "x1", reason: "no-permission" }, { id: "x2", reason: "no-permission" }]);
});

test("partitionBulkDelete: không có quyền xoá nào → không xoá được việc nào, kể cả việc của mình (AC4)", () => {
  const r = partitionBulkDelete(["a", "b"], [item("a", { isOwn: true }), item("b")], () => NONE);
  assert.deepEqual(r.deletable, []);
  assert.equal(r.skipped.every((s) => s.reason === "no-permission"), true);
});

test("partitionBulkDelete: Epic luôn bị bỏ qua, kể cả khi có đủ quyền", () => {
  const r = partitionBulkDelete(["e", "a"], [item("e", { isEpic: true }), item("a")], () => ANY);
  assert.deepEqual(r.deletable, ["a"]);
  assert.deepEqual(r.skipped, [{ id: "e", reason: "epic" }]);
});

test("partitionBulkDelete: việc đang chạy dây chuyền AI bị bỏ qua (AC5)", () => {
  const r = partitionBulkDelete(["a", "p"], [item("a"), item("p", { inPipeline: true })], () => ANY);
  assert.deepEqual(r.deletable, ["a"]);
  assert.deepEqual(r.skipped, [{ id: "p", reason: "in-pipeline" }]);
});

test("partitionBulkDelete: thiếu quyền báo trước lý do dây chuyền AI (không lộ trạng thái việc của người khác)", () => {
  const r = partitionBulkDelete(["p"], [item("p", { inPipeline: true })], () => OWN);
  assert.deepEqual(r.skipped, [{ id: "p", reason: "no-permission" }]);
});

test("partitionBulkDelete: id không còn (đã bị xoá) → bỏ qua 'not-found'; id trùng chỉ tính 1 lần", () => {
  const r = partitionBulkDelete(["a", "gone", "a"], [item("a")], () => ANY);
  assert.deepEqual(r.deletable, ["a"]);
  assert.deepEqual(r.skipped, [{ id: "gone", reason: "not-found" }]);
});

test("partitionBulkDelete: quyền tính theo từng việc (việc ở space khác quyền khác)", () => {
  const r = partitionBulkDelete(["a", "b"], [item("a"), item("b")], (id) => (id === "a" ? ANY : NONE));
  assert.deepEqual(r.deletable, ["a"]);
  assert.deepEqual(r.skipped, [{ id: "b", reason: "no-permission" }]);
});

test("BULK_DELETE_MAX: dùng đúng mức hàng loạt đang có + câu báo vượt giới hạn", () => {
  assert.equal(BULK_DELETE_MAX, BACKLOG_IDS_MAX);
  assert.equal(bulkDeleteLimitMessage(), `Mỗi lần xoá tối đa ${BACKLOG_IDS_MAX} việc`);
  assert.equal(bulkDeleteLimitMessage(20), "Mỗi lần xoá tối đa 20 việc");
});

test("isActiveAiLabel / isActiveAiState: ai:xong không còn tính là đang chạy", () => {
  assert.equal(isActiveAiLabel("ai:dang-code"), true);
  assert.equal(isActiveAiLabel("ai:xong"), false);
  assert.equal(isActiveAiLabel("giao-dien"), false);
  assert.equal(isActiveAiState("ai:cho-review"), true);
  assert.equal(isActiveAiState("ai:xong"), false);
  assert.equal(isActiveAiState(null), false);
  assert.equal(isActiveAiState(""), false);
});

test("bulkDeleteMessage: xoá hết → 'Đã xoá N việc' (AC1)", () => {
  assert.deepEqual(bulkDeleteMessage({ deletedIds: ["a", "b", "c"], skipped: [] }), { kind: "success", text: "Đã xoá 3 việc" });
});

test("bulkDeleteMessage: 1 nhóm lý do → đúng câu của AC3", () => {
  const m = bulkDeleteMessage({
    deletedIds: ["1", "2", "3", "4", "5"],
    skipped: [{ id: "x", reason: "no-permission" }, { id: "y", reason: "no-permission" }],
  });
  assert.deepEqual(m, { kind: "partial", text: "Đã xoá 5 việc, bỏ qua 2 việc bạn không có quyền xoá" });
});

test("bulkDeleteMessage: nhiều nhóm lý do → gom theo nhóm, thứ tự cố định", () => {
  const m = bulkDeleteMessage({
    deletedIds: ["1"],
    skipped: [{ id: "e", reason: "epic" }, { id: "p", reason: "in-pipeline" }, { id: "x", reason: "no-permission" }, { id: "z", reason: "no-permission" }],
  });
  assert.equal(m.kind, "partial");
  assert.equal(
    m.text,
    "Đã xoá 1 việc, bỏ qua 4 việc: 2 việc bạn không có quyền xoá, 1 việc đang chạy trong dây chuyền AI, 1 việc là Epic (Epic phải xoá lẻ)",
  );
});

test("bulkDeleteMessage: không xoá được việc nào → câu kèm lý do", () => {
  const m = bulkDeleteMessage({ deletedIds: [], skipped: [{ id: "p", reason: "in-pipeline" }] });
  assert.deepEqual(m, { kind: "none", text: "Không xoá được việc nào: 1 việc đang chạy trong dây chuyền AI" });
});
