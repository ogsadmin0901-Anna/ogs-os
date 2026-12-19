// node:test — chạy: npx tsx --test src/lib/screen-state-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  resolveListState,
  classifyLoadFailure,
  formatSyncTime,
  initialSyncState,
  isPermissionMessage,
  nextPartState,
  resolveScreenState,
  showsNumbers,
  staleLabel,
  syncReducer,
  type ScreenStateInput,
} from "@/lib/screen-state-model";

const base: ScreenStateInput = { loading: false, failed: false, hasData: true, count: 3, filtered: false };

test("resolveScreenState: chưa có dữ liệu + đang tải → loading (không hiện số 0)", () => {
  const kind = resolveScreenState({ ...base, loading: true, hasData: false, count: 0 });
  assert.equal(kind, "loading");
  assert.equal(showsNumbers(kind), false);
});

test("resolveScreenState: tải lần đầu lỗi → error; đang thử lại → loading", () => {
  assert.equal(resolveScreenState({ ...base, failed: true, hasData: false, count: 0 }), "error");
  assert.equal(resolveScreenState({ ...base, failed: true, loading: true, hasData: false, count: 0 }), "loading");
  assert.equal(showsNumbers("error"), false);
});

test("resolveScreenState: đã có số cũ mà tải lại lỗi → stale (giữ số)", () => {
  const kind = resolveScreenState({ ...base, failed: true });
  assert.equal(kind, "stale");
  assert.equal(showsNumbers(kind), true);
});

test("resolveScreenState: rỗng — không lọc → empty, đang lọc → no-results", () => {
  assert.equal(resolveScreenState({ ...base, count: 0 }), "empty");
  assert.equal(resolveScreenState({ ...base, count: 0, filtered: true }), "no-results");
  assert.equal(resolveScreenState(base), "ready");
});

test("resolveScreenState: máy chủ từ chối thắng mọi trạng thái khác", () => {
  assert.equal(resolveScreenState({ ...base, forbidden: true, failed: true }), "forbidden");
  assert.equal(resolveScreenState({ ...base, forbidden: true, loading: true, hasData: false }), "forbidden");
  assert.equal(showsNumbers("forbidden"), false);
});

test("formatSyncTime / staleLabel: giờ Việt Nam hh:mm", () => {
  const at = Date.UTC(2026, 11, 9, 2, 5); // 09:05 giờ VN
  assert.equal(formatSyncTime(at), "09:05");
  assert.equal(formatSyncTime(Date.UTC(2026, 11, 9, 17, 0)), "00:00");
  assert.equal(staleLabel(at), "Số liệu cũ – cập nhật lúc 09:05");
});

test("syncReducer: lỗi mạng sau khi đã có số → giữ số + mốc cũ (stale); bị từ chối → bỏ dữ liệu", () => {
  let s = initialSyncState<number[]>();
  assert.equal(s.loading, true);
  s = syncReducer(s, { type: "success", data: [1, 2], at: 1000 });
  s = syncReducer(s, { type: "start" });
  s = syncReducer(s, { type: "failure", kind: "network", message: "mạng" });
  assert.deepEqual(s, { data: [1, 2], lastSuccessAt: 1000, loading: false, failed: true, forbidden: null, errorMessage: null });
  assert.equal(resolveScreenState({ loading: s.loading, failed: s.failed, hasData: s.data !== null, count: 2, filtered: false }), "stale");
  s = syncReducer(s, { type: "failure", kind: "forbidden", message: "Không có quyền" });
  assert.deepEqual(s, { data: null, lastSuccessAt: null, loading: false, failed: false, forbidden: "Không có quyền", errorMessage: null });
});

test("initialSyncState: có dữ liệu ban đầu (server đã tải) → không ở trạng thái tải", () => {
  assert.deepEqual(initialSyncState([1], 5), { data: [1], lastSuccessAt: 5, loading: false, failed: false, forbidden: null, errorMessage: null });
});

test("syncReducer: máy chủ báo lỗi nghiệp vụ (bản ghi không còn) → bỏ dữ liệu, báo câu của máy chủ, không phải 'Không có quyền'", () => {
  let s = syncReducer(initialSyncState<number[]>(), { type: "success", data: [1], at: 1 });
  s = syncReducer(s, { type: "failure", kind: "rejected", message: "Dự án không tồn tại hoặc đã bị xoá" });
  assert.deepEqual(s, { data: null, lastSuccessAt: null, loading: false, failed: true, forbidden: null, errorMessage: "Dự án không tồn tại hoặc đã bị xoá" });
  assert.equal(resolveScreenState({ loading: s.loading, failed: s.failed, forbidden: s.forbidden !== null, hasData: false, count: 0, filtered: false }), "error");
});

test("classifyLoadFailure: lỗi quyền / lỗi nghiệp vụ / lỗi mạng", () => {
  assert.equal(classifyLoadFailure(true, "Bạn không phải thành viên của space này"), "forbidden");
  assert.equal(classifyLoadFailure(true, "Forbidden"), "forbidden");
  assert.equal(classifyLoadFailure(true, "Bạn không có quyền xem dự án"), "forbidden");
  assert.equal(classifyLoadFailure(true, "Dự án không tồn tại hoặc đã bị xoá"), "rejected");
  assert.equal(classifyLoadFailure(false, "Không tải được dữ liệu"), "network");
  assert.equal(isPermissionMessage("Space không tồn tại"), false);
});

test("nextPartState: phần số liệu lỗi riêng → giữ giá trị + mốc cũ, gắn cờ; tải được → cập nhật mốc", () => {
  const first = nextPartState<number>(null, null, 10);
  assert.deepEqual(first, { value: null, at: null, failed: true });
  const ok = nextPartState(first, 7, 20);
  assert.deepEqual(ok, { value: 7, at: 20, failed: false });
  assert.deepEqual(nextPartState(ok, null, 30), { value: 7, at: 20, failed: true });
});

test("resolveListState (OGS-167): chưa có bản ghi → empty (kể cả đang lọc); lọc ra rỗng → no-results; có dòng → ready", () => {
  assert.equal(resolveListState(0, 0, false), "empty");
  assert.equal(resolveListState(0, 0, true), "empty");
  assert.equal(resolveListState(5, 0, true), "no-results");
  assert.equal(resolveListState(5, 0, false), "empty");
  assert.equal(resolveListState(5, 2, true), "ready");
  assert.equal(resolveListState(5, 5, false), "ready");
});
