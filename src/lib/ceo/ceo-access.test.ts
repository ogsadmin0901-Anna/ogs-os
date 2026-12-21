// node:test — chạy: npx tsx --test src/lib/ceo/ceo-access.test.ts
// Kiểm quyền Tổng quan CEO (OGS-36): quyền mới có trong catalog, menu ẩn khi không có quyền, và MỌI lối vào (/ceo trả 403 — OGS-188, /ceo/list, mọi server
// action gồm Xuất CSV) đều qua cổng quyền TRƯỚC khi đọc dữ liệu.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PERMISSIONS, PERMISSION_MODULES, DEFAULT_ROLE_GRANTS, V63_ROLE_GRANTS } from "@/lib/rbac/catalog";
import { BUILTIN_MENU, defaultLayout, resolveMenu } from "@/lib/menu/menu-layout";
import { CEO_PAGE_PERMISSIONS, CEO_PERMISSION, CEO_PATH } from "@/lib/ceo/ceo-overview-model";

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

test("quyền 'Xem Tổng quan CEO' có trong catalog, mặc định CHỈ vai trò CEO có (OGS-87; admin bypass), vai trò thường không có", () => {
  const perm = PERMISSIONS.find((p) => p.key === CEO_PERMISSION);
  assert.ok(perm);
  assert.ok(PERMISSION_MODULES.some((m) => m.key === perm.module));
  const holders = Object.entries(DEFAULT_ROLE_GRANTS)
    .filter(([, grants]) => (grants as readonly string[]).includes(CEO_PERMISSION))
    .map(([role]) => role);
  // OGS-166: vai trò CEO của V6.3 (v63_ceo) cũng có — cùng người CEO, gán theo cột Vai trò V6.3.
  assert.deepEqual(holders, ["ceo", "v63_ceo"]);
});

test("menu Tổng quan CEO: có quyền mới thấy, không có quyền thì ẩn", () => {
  const item = BUILTIN_MENU.find((b) => b.key === "ceo");
  assert.equal(item?.href, CEO_PATH);
  assert.equal(item?.perm, CEO_PERMISSION);
  const hrefs = (canSee: (p: string) => boolean) => resolveMenu(defaultLayout(), canSee).flatMap((s) => s.items.map((i) => i.href));
  assert.ok(hrefs((p) => p === CEO_PERMISSION).includes(CEO_PATH));
  assert.equal(hrefs(() => false).includes(CEO_PATH), false);
});

test("mọi server action (danh sách, thẻ, Xuất CSV) gọi requireCeoViewer ở dòng đầu", () => {
  const src = read("src/actions/ceo-overview.ts");
  assert.match(src, /^"use server";/);
  const fns = [...src.matchAll(/export async function (\w+)\([^)]*\)[^\n]*\{\n\s*([^\n]+)/g)];
  assert.deepEqual(fns.map((m) => m[1]).sort(), ["exportCeoListCsv", "getCeoList", "getCeoOverview"]);
  for (const [, name, firstLine] of fns) assert.match(firstLine, /await requireCeoViewer\(\)/, `${name} phải kiểm quyền trước`);
});

test("/ceo/list kiểm quyền trước khi nạp dữ liệu, không quyền → màn Không có quyền", () => {
  const src = read("src/app/(dashboard)/ceo/list/page.tsx");
  const gate = src.indexOf("await ceoPageAccess()");
  const deny = src.indexOf("if (!allowed) return <CeoNoAccess />");
  const firstLoad = Math.min(...["loadFilterOptions(", "cardListPage("].map((s) => src.indexOf(s, gate + 1)).filter((i) => i > 0));
  assert.ok(gate > 0 && deny > gate && firstLoad > deny, "kiểm quyền phải đứng trước mọi truy vấn");
});

test("OGS-188 AC6: /ceo (mọi tab) — dòng đầu trả 403 thật khi thiếu ceo.overview lẫn ceo.view, trước khi đọc tab / nạp dữ liệu", () => {
  assert.deepEqual([...CEO_PAGE_PERMISSIONS], ["ceo.overview", "ceo.view"]);
  const src = read("src/app/(dashboard)/ceo/page.tsx");
  const body = src.slice(src.indexOf("export default async function"));
  const firstStmt = body.split("\n")[1].trim();
  assert.equal(firstStmt, "const session = await requirePermissionOrForbidden(...CEO_PAGE_PERMISSIONS);");
  assert.doesNotMatch(src, /CeoNoAccess|ceoPageAccess/);
  // 4 vai trò V6.3 không phải CEO không có quyền nào trong 2 quyền → 403.
  for (const role of ["v63_mgr", "v63_staff", "v63_fin", "v63_ppl"] as const) {
    assert.equal(V63_ROLE_GRANTS[role].some((p) => (CEO_PAGE_PERMISSIONS as readonly string[]).includes(p)), false, role);
  }
  assert.ok(V63_ROLE_GRANTS.v63_ceo.includes("ceo.overview"));
});

test("cổng quyền dùng đúng quyền mới và chặn bằng ActionError", () => {
  const src = read("src/lib/ceo/ceo-access.ts");
  assert.match(src, /can\(session\.user\.id, CEO_PERMISSION\)\)\) throw new ActionError\(CEO_DENIED\)/);
});
