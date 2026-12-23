import { test } from "node:test";
import assert from "node:assert/strict";
import { createOnce, isUniqueViolationError } from "./finance-idempotency";
import { newRequestId } from "./request-id";

// OGS-203 AC2: bấm Lưu 2 lần / mạng gửi lại cùng client_request_id → chỉ 1 bản ghi, không tốn mã.

/** "DB" giả: bản ghi theo mã gửi lại + bộ đếm mã (giao dịch lỗi thì số quay lại). */
function fakeStore() {
  const rows = new Map<string, { id: string; code: string }>();
  let counter = 0;
  return {
    rows,
    get counter() {
      return counter;
    },
    find: async (rid: string) => rows.get(rid) ?? null,
    /** Tạo trong "giao dịch": cấp số, vấp UNIQUE → trả số lại + ném P2002. */
    create: (rid: string | null) => async () => {
      counter += 1;
      if (rid && rows.has(rid)) {
        counter -= 1;
        throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
      }
      const row = { id: `id${counter}`, code: `INV-2026-${String(counter).padStart(3, "0")}` };
      if (rid) rows.set(rid, row);
      return row;
    },
  };
}

test("AC2: gửi lại cùng mã → trả bản ghi đã tạo, không tạo thêm, không tốn mã", async () => {
  const db = fakeStore();
  const run = () => createOnce({ requestId: "req-0001", find: db.find, create: db.create("req-0001"), isUniqueViolation: isUniqueViolationError });
  const a = await run();
  const b = await run();
  assert.equal(a.reused, false);
  assert.equal(b.reused, true);
  assert.deepEqual(b.row, a.row);
  assert.equal(db.rows.size, 1);
  assert.equal(db.counter, 1);
});

test("AC2: 2 lần gửi chạy song song (cùng lọt qua bước đọc) → lần sau vấp UNIQUE, trả bản ghi của lần trước", async () => {
  const db = fakeStore();
  let calls = 0;
  // Bước đọc đầu tiên của cả 2 lần đều chưa thấy gì (đua nhau), lần đọc sau khi lỗi thì thấy.
  const racyFind = async (rid: string) => (calls++ < 2 ? null : db.find(rid));
  const opts = { requestId: "req-0002", find: racyFind, create: db.create("req-0002"), isUniqueViolation: isUniqueViolationError };
  const [a, b] = await Promise.all([createOnce(opts), createOnce(opts)]);
  assert.equal(db.rows.size, 1);
  assert.equal(db.counter, 1);
  assert.deepEqual(a.row, b.row);
  assert.deepEqual([a.reused, b.reused].sort(), [false, true]);
});

test("Không có mã (lời gọi cũ) → luôn tạo mới; lỗi khác không nuốt", async () => {
  const db = fakeStore();
  await createOnce({ requestId: null, find: db.find, create: db.create(null), isUniqueViolation: isUniqueViolationError });
  await createOnce({ requestId: null, find: db.find, create: db.create(null), isUniqueViolation: isUniqueViolationError });
  assert.equal(db.counter, 2);
  await assert.rejects(
    createOnce({
      requestId: "req-0003",
      find: db.find,
      create: async () => {
        throw new Error("Kỳ đã chốt");
      },
      isUniqueViolation: isUniqueViolationError,
    }),
    /Kỳ đã chốt/,
  );
});

test("Mã gửi lại của form: 32 ký tự hex, mỗi lần mở form một mã khác", () => {
  const a = newRequestId();
  const b = newRequestId();
  assert.match(a, /^[0-9a-f]{32}$/);
  assert.notEqual(a, b);
});
