import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canSubmitQuickCreate,
  defaultQuickAssignee,
  initialQuickCreateSpaceId,
  initialQuickCreateTypeId,
  QUICK_CREATE_CUSTOMER_REQUIRED,
  quickCreateCode,
  quickCreateCodeLabel,
  quickCreateCustomerError,
  quickCreateDescription,
  quickCreateItemHref,
  quickCreateKindOf,
  quickCreateSprints,
  quickCreateTypes,
  spaceIdFromPath,
} from "./quick-create-model";

test("quickCreateKindOf: nhận Story / User Story / Task, không phân biệt hoa thường", () => {
  assert.equal(quickCreateKindOf("Story"), "story");
  assert.equal(quickCreateKindOf(" user story "), "story");
  assert.equal(quickCreateKindOf("TASK"), "task");
  assert.equal(quickCreateKindOf("Epic"), null);
  assert.equal(quickCreateKindOf("Subtask"), null);
  assert.equal(quickCreateKindOf("Deal"), null);
});

test("quickCreateTypes: chỉ giữ User Story + Task, User Story đứng trước, mỗi loại 1 dòng", () => {
  const types = quickCreateTypes([
    { id: "e", name: "Epic" },
    { id: "t", name: "Task" },
    { id: "s1", name: "Story" },
    { id: "s2", name: "User Story" },
    { id: "b", name: "Bug" },
  ]);
  assert.deepEqual(types, [
    { id: "s1", kind: "story", label: "User Story" },
    { id: "t", kind: "task", label: "Việc chính" },
  ]);
});

test("quickCreateTypes: space CRM chỉ có Deal → rỗng; space chỉ có Task → chỉ Task", () => {
  assert.deepEqual(quickCreateTypes([{ id: "d", name: "Deal" }]), []);
  assert.deepEqual(quickCreateTypes([]), []);
  assert.deepEqual(quickCreateTypes([{ id: "t", name: "Task" }]), [{ id: "t", kind: "task", label: "Việc chính" }]);
});

test("spaceIdFromPath: lấy id space từ đường dẫn, ngoài space → null", () => {
  assert.equal(spaceIdFromPath("/spaces/abc123"), "abc123");
  assert.equal(spaceIdFromPath("/spaces/abc123/work-items/x"), "abc123");
  assert.equal(spaceIdFromPath("/spaces"), null);
  assert.equal(spaceIdFromPath("/calendar"), null);
  assert.equal(spaceIdFromPath(null), null);
});

test("initialQuickCreateSpaceId: chọn sẵn space đang mở nếu tạo được, chỉ 1 space thì chọn luôn", () => {
  const spaces = [{ id: "a" }, { id: "b" }];
  assert.equal(initialQuickCreateSpaceId(spaces, "b"), "b");
  assert.equal(initialQuickCreateSpaceId(spaces, "x"), "");
  assert.equal(initialQuickCreateSpaceId(spaces, null), "");
  assert.equal(initialQuickCreateSpaceId([{ id: "a" }], null), "a");
  assert.equal(initialQuickCreateSpaceId([], "a"), "");
});

test("initialQuickCreateTypeId: mặc định User Story, space chỉ có Task → Task", () => {
  const both = { id: "s", name: "S", key: "S", types: quickCreateTypes([{ id: "t", name: "Task" }, { id: "u", name: "Story" }]) };
  assert.equal(initialQuickCreateTypeId(both), "u");
  const taskOnly = { id: "s", name: "S", key: "S", types: quickCreateTypes([{ id: "t", name: "Task" }]) };
  assert.equal(initialQuickCreateTypeId(taskOnly), "t");
  assert.equal(initialQuickCreateTypeId(null), "");
});

test("canSubmitQuickCreate: thiếu Space / Loại / Tên hoặc đang lưu → không bấm được", () => {
  const ok = { spaceId: "s", typeId: "t", title: "Việc mới", saving: false };
  assert.equal(canSubmitQuickCreate(ok), true);
  assert.equal(canSubmitQuickCreate({ ...ok, spaceId: "" }), false);
  assert.equal(canSubmitQuickCreate({ ...ok, typeId: "" }), false);
  assert.equal(canSubmitQuickCreate({ ...ok, title: "   " }), false);
  assert.equal(canSubmitQuickCreate({ ...ok, saving: true }), false);
});

test("quickCreateCode / quickCreateItemHref: mã và link việc vừa tạo", () => {
  assert.equal(quickCreateCode("EXC", 12), "EXC-12");
  assert.equal(quickCreateCode("EXC", null), "EXC");
  assert.equal(quickCreateItemHref("sp1", "it1"), "/spaces/sp1/work-items/it1");
});

test("quickCreateDescription: editor trống (chỉ thẻ / khoảng trắng) coi là chưa nhập mô tả", () => {
  assert.equal(quickCreateDescription(undefined), undefined);
  assert.equal(quickCreateDescription(""), undefined);
  assert.equal(quickCreateDescription("<p></p>"), undefined);
  assert.equal(quickCreateDescription("<p><br></p><p>  &nbsp; </p>"), undefined);
});

test("quickCreateDescription: có chữ hoặc chỉ có ảnh / video thì giữ nguyên HTML", () => {
  assert.equal(quickCreateDescription("<p><strong>Làm</strong> ngay</p>"), "<p><strong>Làm</strong> ngay</p>");
  assert.equal(quickCreateDescription('<p><img src="https://r2/x.png"></p>'), '<p><img src="https://r2/x.png"></p>');
  assert.equal(quickCreateDescription('<video src="https://r2/x.mp4"></video>'), '<video src="https://r2/x.mp4"></video>');
});

test("quickCreateSprints: bỏ sprint đã kết thúc, sprint đang chạy lên đầu, nhãn có khoảng ngày", () => {
  const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
  const sprints = quickCreateSprints([
    { id: "p1", name: "Sprint 13", status: "PLANNING", startDate: d("2026-12-08"), endDate: d("2026-12-14"), current: false },
    { id: "c", name: "Sprint 11", status: "COMPLETED", startDate: null, endDate: null, current: false },
    { id: "a", name: "Sprint 12", status: "ACTIVE", startDate: d("2026-12-01"), endDate: d("2026-12-07"), current: true },
    { id: "p2", name: "Sprint 14", status: "PLANNING", startDate: null, endDate: null, current: false },
  ]);
  assert.deepEqual(sprints, [
    { id: "a", label: "Sprint 12 (01/12–07/12) · đang chạy" },
    { id: "p1", label: "Sprint 13 (08/12–14/12)" },
    { id: "p2", label: "Sprint 14" },
  ]);
  assert.deepEqual(quickCreateSprints([]), []);
});

test("OGS-131 quickCreateCustomerError: space CRM (Clients) chưa chọn khách → \"Chọn khách hàng\"; space thường không cần khách", () => {
  assert.equal(QUICK_CREATE_CUSTOMER_REQUIRED, "Chọn khách hàng");
  assert.equal(quickCreateCustomerError({ requiresCustomer: true }, ""), "Chọn khách hàng");
  assert.equal(quickCreateCustomerError({ requiresCustomer: true }, "  "), "Chọn khách hàng");
  assert.equal(quickCreateCustomerError({ requiresCustomer: true }, null), "Chọn khách hàng");
  assert.equal(quickCreateCustomerError({ requiresCustomer: true }, "cus1"), null);
  assert.equal(quickCreateCustomerError({ requiresCustomer: false }, ""), null);
  assert.equal(quickCreateCustomerError({}, ""), null);
  assert.equal(quickCreateCustomerError(null, ""), null);
});

test("OGS-131 quickCreateCodeLabel: \"PRJ005 · Tên\", chưa có mã → chỉ tên", () => {
  assert.equal(quickCreateCodeLabel("PRJ005", "Adiva · TikTok Shop"), "PRJ005 · Adiva · TikTok Shop");
  assert.equal(quickCreateCodeLabel(null, "Deal mới"), "Deal mới");
});

test("OGS-235 AC3: Tạo việc điền sẵn Người làm = người tạo khi người tạo có trong danh sách chọn của space", () => {
  const members = [{ id: "an.thien" }, { id: "sang" }];
  assert.equal(defaultQuickAssignee("sang", members), "sang");
  // Không có trong danh sách (vd Admin không là thành viên) / chưa biết người tạo → "Chưa giao".
  assert.equal(defaultQuickAssignee("admin", members), "");
  assert.equal(defaultQuickAssignee(undefined, members), "");
  assert.equal(defaultQuickAssignee("sang", []), "");
});

test("OGS-243: Tạo việc từ cảnh báo — Người làm gợi ý nếu có trong danh sách chọn, không thì về người tạo", () => {
  const members = [{ id: "sang" }, { id: "an" }];
  assert.equal(defaultQuickAssignee("sang", members, "an"), "an");
  assert.equal(defaultQuickAssignee("sang", members, "nguoi-ngoai"), "sang");
  assert.equal(defaultQuickAssignee("admin", members, "nguoi-ngoai"), "");
  assert.equal(defaultQuickAssignee("sang", members, null), "sang");
});
