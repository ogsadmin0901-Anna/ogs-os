import { test } from "node:test";
import assert from "node:assert/strict";
import { toAttachmentRefs } from "./attachments-model";

test("toAttachmentRefs: giữ id / loại / tên / mime / cỡ cho bot chọn tệp cần tải", () => {
  const rows = [{ id: "a1", kind: "IMAGE", fileName: "ck.png", mimeType: "image/png", fileSize: 1234 }];
  assert.deepEqual(toAttachmentRefs(rows), [{ id: "a1", kind: "IMAGE", name: "ck.png", mimeType: "image/png", size: 1234 }]);
  assert.deepEqual(toAttachmentRefs([]), []);
});
