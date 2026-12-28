import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildCustomerProjectMap,
  isProjectMismatch,
  mergeCustomerProjects,
  isProjectOfCustomer,
  projectAfterCustomerChange,
  projectOptionsForCustomer,
} from "./customer-project-model";

// Dữ liệu giống ca Anna nêu (OGS-292): Adiva gắn PRJ002, không gắn PRJ000.
const map = buildCustomerProjectMap([
  { customerId: "adiva", projectId: "prj002" },
  { customerId: "adiva", projectId: "prj005" },
  { customerId: "adiva", projectId: "prj002" },
  { customerId: "lmoon", projectId: "prj000" },
]);
const projects = [
  { value: "prj000", label: "PRJ000 · OGS AI OS" },
  { value: "prj002", label: "PRJ002 · L'Moon" },
  { value: "prj005", label: "PRJ005 · Adiva Shop" },
];

test("buildCustomerProjectMap: gom theo khách, bỏ trùng", () => {
  assert.deepEqual(map, { adiva: ["prj002", "prj005"], lmoon: ["prj000"] });
});

test("projectOptionsForCustomer: chưa chọn khách → ô Dự án trống", () => {
  assert.deepEqual(projectOptionsForCustomer(projects, map, ""), []);
});

test("projectOptionsForCustomer: chỉ dự án đã gắn với khách (AC4 — không có PRJ000 ở Adiva)", () => {
  assert.deepEqual(projectOptionsForCustomer(projects, map, "adiva").map((p) => p.value), ["prj002", "prj005"]);
  assert.deepEqual(projectOptionsForCustomer(projects, map, "khach-moi"), []);
});

test("isProjectOfCustomer: thiếu khách / dự án → false", () => {
  assert.equal(isProjectOfCustomer(map, "adiva", "prj002"), true);
  assert.equal(isProjectOfCustomer(map, "adiva", "prj000"), false);
  assert.equal(isProjectOfCustomer(map, "", "prj002"), false);
  assert.equal(isProjectOfCustomer(map, "adiva", null), false);
});

test("projectAfterCustomerChange: đổi khách → xoá dự án không thuộc khách mới", () => {
  assert.equal(projectAfterCustomerChange(map, "lmoon", "prj002"), "");
  assert.equal(projectAfterCustomerChange(map, "adiva", "prj005"), "prj005");
  assert.equal(projectAfterCustomerChange(map, "", "prj005"), "");
});

test("isProjectMismatch: chỉ khi có cả khách lẫn dự án mà không gắn nhau (AC6)", () => {
  assert.equal(isProjectMismatch(map, "adiva", "prj000"), true);
  assert.equal(isProjectMismatch(map, "adiva", "prj002"), false);
  assert.equal(isProjectMismatch(map, null, "prj000"), false);
  assert.equal(isProjectMismatch(map, "adiva", null), false);
});

test("OGS-356 mergeCustomerProjects: gộp liên kết khách–dự án + phụ lục, bỏ trùng, bỏ dòng chưa cấp PRJ, giữ thứ tự", () => {
  const merged = mergeCustomerProjects(
    [
      { customerId: "c1", projectId: "p1" },
      { customerId: "c2", projectId: "p3" },
    ],
    [
      { customerId: "c1", projectId: "p2" },
      { customerId: "c1", projectId: "p1" },
      { customerId: "c3", projectId: null },
    ],
    [{ customerId: "c1", projectId: "p2" }],
  );
  assert.deepEqual(merged, { c1: ["p1", "p2"], c2: ["p3"] });
  assert.deepEqual(mergeCustomerProjects(), {});
});
