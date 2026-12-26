import { test } from "node:test";
import assert from "node:assert/strict";
import { TimeoutError, withTimeout } from "./with-timeout";

test("OGS-291: xong trước hạn → trả kết quả; lỗi của việc giữ nguyên", async () => {
  assert.equal(await withTimeout(Promise.resolve(7), 50), 7);
  await assert.rejects(withTimeout(Promise.reject(new Error("hỏng")), 50), /hỏng/);
});

test("OGS-291: quá hạn → TimeoutError", async () => {
  const never = new Promise<number>(() => {});
  await assert.rejects(withTimeout(never, 10, "notifications"), (err: unknown) => err instanceof TimeoutError && /notifications/.test(err.message));
});
