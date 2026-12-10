import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

// AC6 (OGS-91): mọi action của luồng nhập từ SALES Sheet kiểm Admin hệ thống ĐẦU TIÊN — gọi thẳng bằng tài khoản không phải Admin
// bị từ chối trước khi đọc file / đọc hay ghi DB. Kiểm trên mã nguồn (action cần phiên đăng nhập + DB thật, không chạy được ở đây).

const src = readFileSync(path.join(__dirname, "crm-sales-sheet-import.ts"), "utf8");

test("Hàm kiểm quyền: đăng nhập → isSystemAdmin (từ chối) → rồi mới đọc space", () => {
  const body = src.slice(src.indexOf("async function requireAdminCrmSpace"), src.indexOf("async function readUpload"));
  const auth = body.indexOf("await requireAuth()");
  const admin = body.indexOf("if (!isSystemAdmin(session)) throw new ActionError(");
  const dbRead = body.indexOf("db.");
  assert.ok(auth > 0 && admin > auth && dbRead > admin, "thứ tự kiểm quyền sai");
});

test("Mọi action export gọi requireAdminCrmSpace ở dòng đầu", () => {
  const actions = [...src.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{\n([^\n]*)/g)];
  assert.deepEqual(actions.map((m) => m[1]).sort(), ["confirmSalesSheetImport", "getSalesSheetBatch", "listSalesSheetBatches", "previewSalesSheetImport"]);
  for (const [, name, firstLine] of actions) assert.match(firstLine, /^\s+const ctx = await requireAdminCrmSpace\(spaceId\);$/, name);
});
