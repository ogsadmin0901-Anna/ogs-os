import { test } from "node:test";
import assert from "node:assert/strict";
import { FINANCE_SPACE_KEY, FINANCE_TASKS_HREF, finSpaceRedirect, spaceFrameOf } from "./space-frame-model";
import { FINANCE_SPACE_KEY as AREA_FINANCE_KEY } from "@/lib/tasks/task-area-model";

test("OGS-381: khung theo mã / loại space", () => {
  assert.equal(spaceFrameOf({ type: "CRM", key: "CRM" }), "clients");
  assert.equal(spaceFrameOf({ type: "CRM", key: "crm" }), "clients");
  // Space CRM chưa biết mã (dữ liệu cũ / đoán theo đường dẫn) → như trước.
  assert.equal(spaceFrameOf({ type: "CRM" }), "clients");
  assert.equal(spaceFrameOf({ type: "CRM", key: "FIN" }), "finance");
  assert.equal(spaceFrameOf({ type: "CRM", key: " fin " }), "finance");
  // Mã FIN thắng loại space.
  assert.equal(spaceFrameOf({ type: "HR_FIN", key: "FIN" }), "finance");
  for (const key of ["PEP", "OGS", "OTH"]) assert.equal(spaceFrameOf({ type: "CRM", key }), "neutral", key);
  assert.equal(spaceFrameOf({ type: "SCRUM", key: "OGS" }), "default");
  assert.equal(spaceFrameOf({ type: "HR_FIN", key: "HRF" }), "default");
  assert.equal(spaceFrameOf(null), "default");
  assert.equal(spaceFrameOf(undefined), "default");
});

test("OGS-381: mã FIN khai 1 chỗ — hộp Tạo việc dùng cùng hằng", () => {
  assert.equal(FINANCE_SPACE_KEY, "FIN");
  assert.equal(AREA_FINANCE_KEY, FINANCE_SPACE_KEY);
});

test("OGS-381: link cũ của space FIN — giữ chi tiết việc + Cài đặt space", () => {
  for (const path of ["/spaces/fin/work-items/w1", "/spaces/fin/work-items/w1/spec", "/spaces/fin/settings", "/spaces/fin/settings/roles"]) {
    assert.equal(finSpaceRedirect(path, "fin", "crm1"), null, path);
  }
});

test("OGS-381: trang khách hàng của FIN → Khách hàng Studio (space Clients)", () => {
  assert.equal(finSpaceRedirect("/spaces/fin/customers", "fin", "crm1"), "/spaces/crm1/customers");
  assert.equal(finSpaceRedirect("/spaces/fin/pipeline", "fin", "crm1"), "/spaces/crm1/customers");
  assert.equal(finSpaceRedirect("/spaces/fin/customer-kanban", "fin", "crm1"), "/spaces/crm1/customers");
  assert.equal(finSpaceRedirect("/spaces/fin/campaigns/c1", "fin", "crm1"), "/spaces/crm1/customers");
  // Hồ sơ 1 khách → Client 360 của khách đó.
  assert.equal(finSpaceRedirect("/spaces/fin/customers/k1", "fin", "crm1"), "/spaces/crm1/customers?tab=client&customer=k1");
  assert.equal(finSpaceRedirect("/spaces/fin/customers/k1/brands/b1", "fin", "crm1"), "/spaces/crm1/customers?tab=client&customer=k1");
  assert.equal(finSpaceRedirect("/spaces/fin/customers/new", "fin", "crm1"), "/spaces/crm1/customers");
  assert.equal(finSpaceRedirect("/spaces/fin/customers/brands/new", "fin", "crm1"), "/spaces/crm1/customers");
  // Không có space Clients → mục Khách hàng tự chọn.
  assert.equal(finSpaceRedirect("/spaces/fin/customers", "fin", null), "/crm");
});

test("OGS-381: trang danh sách khác của FIN → Báo cáo & Tài chính › Công việc (không 404)", () => {
  assert.equal(FINANCE_TASKS_HREF, "/finance?tab=tasks");
  for (const suffix of ["", "/", "/board", "/projects", "/projects/p1", "/sheets", "/sheets/s1", "/timeline", "/dashboard", "/search", "/roadmap", "/approvals", "/la"]) {
    assert.equal(finSpaceRedirect(`/spaces/fin${suffix}`, "fin", "crm1"), FINANCE_TASKS_HREF, suffix);
  }
});

test("OGS-381: đường dẫn không thuộc space đó → không chuyển", () => {
  assert.equal(finSpaceRedirect("/spaces/other/customers", "fin", "crm1"), null);
  assert.equal(finSpaceRedirect("/finance", "fin", "crm1"), null);
  assert.equal(finSpaceRedirect(null, "fin", "crm1"), null);
  assert.equal(finSpaceRedirect("", "fin", "crm1"), null);
});
