// node:test — chạy: npx tsx --test src/lib/ceo/ceo-access.test.ts
// Kiểm quyền Tổng quan CEO (OGS-36): quyền mới có trong catalog, menu ẩn khi không có quyền, và MỌI lối vào (2 trang, mọi server
// action gồm Xuất CSV) đều qua cổng quyền TRƯỚC khi đọc dữ liệu.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PERMISSIONS, PERMISSION_MODULES, DEFAULT_ROLE_GRANTS } from "@/lib/rbac/catalog";
import { BUILTIN_MENU, defaultLayout, resolveMenu } from "@/lib/menu/menu-layout";
import { CEO_PERMISSION, CEO_PATH } from "@/lib/ceo/ceo-overview-model";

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

test("2 trang (/ceo, /ceo/list) kiểm quyền trước khi nạp dữ liệu, không quyền → màn Không có quyền", () => {
  for (const rel of ["src/app/(dashboard)/ceo/page.tsx", "src/app/(dashboard)/ceo/list/page.tsx"]) {
    const src = read(rel);
    const gate = src.indexOf("await ceoPageAccess()");
    const deny = src.indexOf("if (!allowed) return <CeoNoAccess />");
    const firstLoad = Math.min(...["loadFilterOptions(", "loadOverview(", "cardListPage("].map((s) => src.indexOf(s, gate + 1)).filter((i) => i > 0));
    assert.ok(gate > 0 && deny > gate && firstLoad > deny, `${rel}: kiểm quyền phải đứng trước mọi truy vấn`);
  }
});

test("cổng quyền dùng đúng quyền mới và chặn bằng ActionError", () => {
  const src = read("src/lib/ceo/ceo-access.ts");
  assert.match(src, /can\(session\.user\.id, CEO_PERMISSION\)\)\) throw new ActionError\(CEO_DENIED\)/);
});
