// node:test — chạy: npx tsx --test src/lib/action-error.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { ActionError, actionErrorMessage, isActionError, isNetworkError } from "@/lib/action-error";

test("isActionError: lỗi nghiệp vụ / quyền server ném (ActionError, cả khi Next chỉ giữ digest) → true", () => {
  assert.equal(isActionError(new ActionError("Bạn không phải thành viên của space này")), true);
  const masked = { message: "An error occurred … omitted in production", digest: new ActionError("Unauthorized").digest + "@E1" };
  assert.equal(isActionError(masked), true);
  assert.equal(actionErrorMessage(masked), "Unauthorized");
});

test("isActionError: lỗi mạng / lỗi lạ bị che → false", () => {
  assert.equal(isActionError(new TypeError("Failed to fetch")), false);
  assert.equal(isActionError({ message: "omitted in production", digest: "12345" }), false);
  assert.equal(isActionError(null), false);
  assert.equal(isActionError("lỗi"), false);
});

test("isNetworkError: câu mất mạng của Chrome / Firefox / Safari → true; lỗi nghiệp vụ, lỗi lạ → false", () => {
  assert.equal(isNetworkError(new TypeError("Failed to fetch")), true);
  assert.equal(isNetworkError(new TypeError("NetworkError when attempting to fetch resource.")), true);
  assert.equal(isNetworkError(new TypeError("Load failed")), true);
  assert.equal(isNetworkError(new ActionError("Failed to fetch")), false);
  assert.equal(isNetworkError(new Error("Không đủ tồn kho")), false);
  assert.equal(isNetworkError(null), false);
});

test("actionErrorMessage: lỗi mạng → 'Không có kết nối, thử lại' (OGS-74), không lộ 'Failed to fetch'", () => {
  assert.equal(actionErrorMessage(new TypeError("Failed to fetch"), "Mất kết nối — thử lại"), "Không có kết nối, thử lại");
  assert.equal(actionErrorMessage(new ActionError("Bạn không có quyền sửa khách này"), "x"), "Bạn không có quyền sửa khách này");
});
