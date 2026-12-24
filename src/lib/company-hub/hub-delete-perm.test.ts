// node:test — chạy: npx tsx --test src/lib/company-hub/hub-delete-perm.test.ts
// OGS-252 (Anna 24/12): chỉ CEO (vai cũ + V6.3) và People được Xoá tài liệu Company Hub — quyền riêng companyHub.delete, "chỉ gán" (Admin
// không tự có). Thêm / Sửa vẫn theo companyHub.manage như cũ. Kiểm: ai có quyền, máy chủ chặn ở 4 hàm xoá, file SQL khớp catalog, chữ
// "Vi mô (doanh nghiệp)".
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_ROLE_GRANTS, EXPLICIT_ONLY_PERMISSIONS, HUB_DELETE_GRANTS, PERMISSIONS } from "@/lib/rbac/catalog";
import type { UserGrants } from "@/lib/rbac/permission-model";
import { hubViewerFromGrants, type HubViewer } from "./hub-model";
import { deleteCompanyInfo, deleteMarketUpdate, deleteTemplate, deleteTraining, HubStoreError } from "./hub-store";
import { hubDefaultRoleKeys, HUB_PERMISSIONS } from "./hub-seed";
import { hubAppTranslator } from "./hub-i18n-app";

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), "utf8");
const grants = (keys: readonly string[], isAdmin = false): UserGrants => ({ isAdmin, isSystem: false, keys: new Set(keys) });
const viewerOf = (roleKey: string) => hubViewerFromGrants("u", grants(DEFAULT_ROLE_GRANTS[roleKey] ?? []));

test("quyền companyHub.delete có trong danh mục, là quyền chỉ gán, nạp cùng quyền Hub", () => {
  assert.ok(PERMISSIONS.some((p) => p.key === "companyHub.delete" && p.module === "companyHub"));
  assert.ok(EXPLICIT_ONLY_PERMISSIONS.has("companyHub.delete"), "Admin không tự có");
  assert.ok((HUB_PERMISSIONS as readonly string[]).includes("companyHub.delete"));
  assert.deepEqual(hubDefaultRoleKeys("companyHub.delete").sort(), ["ceo", "v63_ceo", "v63_finppl", "v63_ppl"]);
});

test("ai được Xoá: CEO cũ, CEO V6.3, People (và vai gộp Tài chính & Nhân sự); Admin và vai khác không", () => {
  for (const role of ["ceo", "v63_ceo", "v63_ppl", "v63_finppl"]) assert.equal(viewerOf(role).canDelete, true, role);
  for (const role of ["hr", "hr_admin", "accountant", "qa", "dev", "sale", "operation", "v63_mgr", "v63_staff", "v63_fin", "v63_salesops"]) {
    assert.equal(viewerOf(role).canDelete, false, role);
  }
  assert.equal(hubViewerFromGrants("a", grants([], true)).canDelete, false, "Admin hệ thống");
  assert.equal(hubViewerFromGrants("a", grants(["companyHub.delete"], true)).canDelete, true, "Admin được gán thêm quyền ở trang Phân quyền");
  // Có quyền Xoá mà không có quyền Xem Hub → không dùng được.
  assert.equal(hubViewerFromGrants("a", grants(["companyHub.delete"])).canDelete, false);
  // Bot / tài khoản hệ thống: không.
  assert.equal(hubViewerFromGrants("bot", { isAdmin: true, isSystem: true, keys: new Set(["companyHub.view", "companyHub.delete"]) }).canDelete, false);
});

test("Thêm / Sửa không đổi: CEO cũ + Admin quản lý; CEO V6.3 / People chưa có quyền quản lý", () => {
  assert.equal(viewerOf("ceo").canManage, true);
  assert.equal(hubViewerFromGrants("a", grants([], true)).canManage, true);
  assert.equal(viewerOf("v63_ceo").canManage, false);
  assert.equal(viewerOf("v63_ppl").canManage, false);
});

test("máy chủ: 4 hàm xoá từ chối người không có quyền Xoá (kể cả người Quản lý / Admin) trước khi đụng DB", async () => {
  const manager: HubViewer = { userId: "m", canView: true, canManage: true, canViewCore: true, canDelete: false };
  const noDb = null as never;
  const forbidden = (err: unknown) => err instanceof HubStoreError && err.code === "forbidden";
  for (const fn of [deleteCompanyInfo, deleteTemplate, deleteTraining, deleteMarketUpdate]) {
    await assert.rejects(fn(noDb, manager, "x"), forbidden, fn.name);
  }
});

test("action: 4 hàm xoá kiểm quyền Xoá riêng (requireHubDelete), không theo quyền Quản lý", () => {
  const src = read("src/actions/company-hub.ts");
  assert.match(src, /const remove = \(fn: \(viewer: HubViewer\) => Promise<DeleteResult>\) => write\(fn, requireHubDelete\);/);
  for (const [action, store] of [
    ["deleteHubCompanyInfo", "deleteCompanyInfo"],
    ["deleteHubTemplate", "deleteTemplate"],
    ["deleteHubTraining", "deleteTraining"],
    ["deleteHubMarketUpdate", "deleteMarketUpdate"],
  ]) {
    assert.match(src, new RegExp(`export async function ${action}\\(id: unknown\\) \\{\\n  await remove\\(\\(viewer\\) => ${store}\\(db, viewer, idOf\\(id\\)\\)\\);`), action);
  }
  const access = read("src/lib/company-hub/hub-access.ts");
  assert.match(access, /export async function requireHubDelete\(\)[\s\S]*?if \(!result\.viewer\.canDelete\) throw new ActionError/);
});

test("file SQL cấp quyền khớp catalog: CEO cũ, CEO V6.3, People, vai gộp; không Admin; chạy lại an toàn", () => {
  const sql = read("prisma/sql/2026-12-24-ogs252-hub-delete-perm.sql").replace(/--[^\n]*/g, "");
  const granted = [...sql.matchAll(/\('(\w+)', 'companyHub\.delete'\)/g)].map((m) => m[1]).sort();
  assert.deepEqual(granted, [...Object.keys(HUB_DELETE_GRANTS), "v63_finppl"].sort());
  assert.deepEqual(granted, hubDefaultRoleKeys("companyHub.delete").sort());
  assert.match(sql, /r\."isAdmin" = false/);
  assert.equal(sql.match(/ON CONFLICT DO NOTHING/g)?.length, 2);
  assert.doesNotMatch(sql, /\bBEGIN\b|\bCOMMIT\b|^\\/m);
});

test("chữ: chuyên mục Vi mô hiện 'Vi mô (doanh nghiệp)', khác 'Vĩ mô'; chữ mới của bảng có đủ VI / EN", () => {
  const vi = hubAppTranslator("vi");
  const en = hubAppTranslator("en");
  assert.equal(vi("marketCategory.MICRO"), "Vi mô (doanh nghiệp)");
  assert.equal(vi("marketCategory.MACRO"), "Vĩ mô");
  assert.equal(en("marketCategory.MICRO"), "Micro (business)");
  assert.equal(vi("list.empty"), "Chưa có tài liệu");
  assert.equal(vi("list.open"), "Mở");
  assert.equal(en("list.open"), "Open");
});
