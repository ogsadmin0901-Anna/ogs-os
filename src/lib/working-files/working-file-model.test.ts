import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isLockedColumn } from "@/lib/crm/customer-working-link-column-model";
import { mobileChipColumn, parseWorkingLinkInput, isRequiredWorkingLinkColumn } from "@/lib/crm/customer-working-link-model";
import { v63RoleKey } from "@/lib/rbac/v63-model";
import {
  WORKING_FILE_AREAS,
  canAccessWorkingFiles,
  canDeleteWorkingFile,
  defaultWorkingFileColumns,
  isWorkingFileArea,
  workingFileActorOf,
} from "./working-file-model";

// OGS-302 — luật quyền + cột mặc định của tab Working File (Tài chính / Nhân sự).

const root = join(__dirname, "..", "..", "..");

const actor = (userId: string, roleKeys: string[], userRole = "DEV") => workingFileActorOf(userId, userRole, roleKeys);

test("AC1 / AC2: chỉ CEO và vai gộp Tài chính & Nhân sự thấy tab, xem / thêm / sửa", () => {
  assert.equal(canAccessWorkingFiles(actor("ceo", [v63RoleKey("ceo")])), true);
  assert.equal(canAccessWorkingFiles(actor("finppl", [v63RoleKey("finppl")])), true);
  // Mọi vai khác không thấy — kể cả vai Tài chính riêng, Nhân sự riêng, Kế toán, Admin, Quản lý / nhân viên kinh doanh, vai cũ.
  for (const keys of [["v63_fin"], ["v63_ppl"], ["accountant"], ["admin"], ["v63_mgr"], ["v63_staff"], ["ceo"], ["hr", "hr_admin"], ["finance"], []]) {
    assert.equal(canAccessWorkingFiles(actor("u", keys)), false, keys.join(","));
  }
  // Admin hệ thống (User.role ADMIN) không tự có quyền.
  assert.equal(canAccessWorkingFiles(actor("adm", ["admin"], "ADMIN")), false);
  // Tài khoản hệ thống (bot) không bao giờ có quyền, kể cả khi bị gán nhầm vai.
  assert.equal(canAccessWorkingFiles(actor("bot", [v63RoleKey("ceo"), v63RoleKey("finppl")], "SYSTEM")), false);
  assert.equal(canAccessWorkingFiles(workingFileActorOf("x", null, [v63RoleKey("ceo")])), false);
});

test("AC3: xoá — CEO xoá mọi link; vai gộp chỉ xoá link mình thêm; người không có quyền không xoá được cả link mình thêm", () => {
  const ceo = actor("ceo", [v63RoleKey("ceo")]);
  const fp = actor("fp", [v63RoleKey("finppl")]);
  assert.equal(canDeleteWorkingFile(ceo, { createdById: "fp" }), true);
  assert.equal(canDeleteWorkingFile(ceo, { createdById: null }), true);
  assert.equal(canDeleteWorkingFile(fp, { createdById: "fp" }), true);
  assert.equal(canDeleteWorkingFile(fp, { createdById: "ceo" }), false);
  assert.equal(canDeleteWorkingFile(fp, { createdById: null }), false);
  // Người thêm đã mất vai (đổi sang vai Tài chính riêng) → không xoá được nữa.
  assert.equal(canDeleteWorkingFile(actor("fp", ["v63_fin"]), { createdById: "fp" }), false);
});

test("khu: chỉ finance / hr", () => {
  assert.deepEqual([...WORKING_FILE_AREAS], ["finance", "hr"]);
  assert.equal(isWorkingFileArea("finance"), true);
  assert.equal(isWorkingFileArea("hr"), true);
  for (const v of ["FINANCE", "clients", "", null, undefined, 1]) assert.equal(isWorkingFileArea(v), false, String(v));
});

test("cột mặc định: Name · URL · Nhóm · Source · Status · Created time; Nhóm đúng danh sách PO chốt", () => {
  const fin = defaultWorkingFileColumns("finance");
  const hr = defaultWorkingFileColumns("hr");
  assert.deepEqual(
    fin.map((c) => c.name),
    ["Name", "URL", "Nhóm", "Source", "Status", "Created time"],
  );
  assert.deepEqual(
    fin.find((c) => c.key === "group")?.options.map((o) => o.name),
    ["Hóa đơn", "Thuế", "Hợp đồng", "Ngân hàng"],
  );
  assert.deepEqual(
    hr.find((c) => c.key === "group")?.options.map((o) => o.name),
    ["Lương", "Hợp đồng lao động", "BHXH"],
  );
  // 2 khu không trùng id cột / lựa chọn.
  const ids = (cols: typeof fin) => cols.flatMap((c) => [c.id, ...c.options.map((o) => o.id)]);
  assert.equal(new Set([...ids(fin), ...ids(hr)]).size, ids(fin).length + ids(hr).length);
  // Source là cột chọn bình thường (Q3): không khoá, không bắt buộc, không có lựa chọn Internal được bảo vệ.
  const source = fin.find((c) => c.name === "Source")!;
  assert.equal(source.key, null);
  assert.equal(isLockedColumn(source), false);
  assert.equal(isRequiredWorkingLinkColumn(source), false);
  assert.ok(source.options.every((o) => !o.key));
  // Name / URL / Status là cột hệ thống (không xoá / đổi kiểu); Nhóm sửa / xoá được.
  assert.deepEqual(
    fin.filter(isLockedColumn).map((c) => c.key),
    ["name", "url", "status"],
  );
});

test("điện thoại: chip của dòng gọn là cột Nhóm (bảng không có cột Type); ẩn Nhóm thì không có chip", () => {
  const fin = defaultWorkingFileColumns("finance");
  assert.equal(mobileChipColumn(fin)?.key, "group");
  assert.equal(mobileChipColumn(fin.map((c) => (c.key === "group" ? { ...c, hidden: true } : c))), null);
});

test("thêm link: chỉ cần Name + URL; Nhóm / Source tuỳ chọn; Status mặc định Active", () => {
  const fin = defaultWorkingFileColumns("finance");
  const r = parseWorkingLinkInput(fin, { wfc_fin_name: "Bảng lương T12", wfc_fin_url: "https://docs.google.com/spreadsheets/d/x" });
  assert.ok("value" in r);
  assert.equal(r.value.values.wfc_fin_status, "wfo_fin_st_active");
  assert.equal(r.value.internal, false);
  const bad = parseWorkingLinkInput(fin, { wfc_fin_name: "A", wfc_fin_url: "drive.google.com" });
  assert.deepEqual(bad, { error: "URL: link phải bắt đầu bằng http:// hoặc https://" });
});

test("file SQL tạo đúng id cột / lựa chọn như code (máy chủ tự tạo lại khi DB trống)", () => {
  const sql = readFileSync(join(root, "prisma/sql/2026-12-26-ogs302-working-file.sql"), "utf8");
  for (const area of WORKING_FILE_AREAS) {
    for (const c of defaultWorkingFileColumns(area)) {
      assert.match(sql, new RegExp(`'${c.id}', '${area === "finance" ? "FINANCE" : "HR"}', ${c.key ? `'${c.key}'` : "NULL"}, '${c.name}', '${c.type}', ${c.position},`), c.id);
      for (const o of c.options) assert.ok(sql.includes(`"id": "${o.id}", "name": "${o.name}", "color": "${o.color}"`), o.id);
    }
  }
  // Chỉ thêm (không sửa / xoá dữ liệu cũ), không tự BEGIN / COMMIT — bỏ dòng chú thích trước khi xét.
  const code = sql
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("--"))
    .join("\n");
  assert.doesNotMatch(code, /^\s*(BEGIN|COMMIT)\b/im);
  assert.doesNotMatch(code, /\b(DELETE|UPDATE|DROP TABLE|TRUNCATE)\b/i);
  assert.match(sql, /ON CONFLICT DO NOTHING;/);
});
