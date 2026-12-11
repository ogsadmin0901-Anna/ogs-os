import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ALL_CATEGORIES,
  MSG,
  PIC_ROLE_PROJECT_LEAD,
  NEW_EPIC,
  appliedNotice,
  applyBulkPic,
  CUSTOMER_PROJECTS_TAB,
  canSubmitApply,
  customerOptionLabel,
  customerProjectsHref,
  defaultEpicChoice,
  defaultEpicId,
  defaultPicId,
  filterTemplatesByCategory,
  formatYmd,
  groupSteps,
  isTemplateApplyConflict,
  initialAssignees,
  pendingStepIds,
  resolveStepAssignee,
  selectStepsToCreate,
  stepAssigneeId,
  stepDescriptionHtml,
  stepDueDate,
  stepsMissingPic,
  submitLabel,
} from "./apply-model";
import { visibleCustomerProfileTabs } from "@/lib/crm/customer-profile-model";
import { PROCESS_TEMPLATE_SEEDS, UGC_BOOKING_V1 } from "./seed-data";

test("stepDueDate: Ngày bắt đầu + offsetDays theo ngày lịch, qua tháng / năm / năm nhuận", () => {
  assert.equal(stepDueDate("2026-12-09", 0), "2026-12-09");
  assert.equal(stepDueDate("2026-12-09", 1), "2026-12-10");
  assert.equal(stepDueDate("2026-12-25", 19), "2027-01-13");
  assert.equal(stepDueDate("2028-02-27", 3), "2028-03-01");
  // offset âm / lẻ không xảy ra (DB chặn) nhưng không làm hạn lùi trước ngày bắt đầu.
  assert.equal(stepDueDate("2026-12-09", -2), "2026-12-09");
  assert.equal(stepDueDate("2026-12-09", 1.7), "2026-12-10");
});

test("stepAssigneeId: chỉ gán người phụ trách khi bước có vai trò PROJECT_LEAD và dự án có người", () => {
  assert.equal(stepAssigneeId(PIC_ROLE_PROJECT_LEAD, "u1"), "u1");
  assert.equal(stepAssigneeId(PIC_ROLE_PROJECT_LEAD, null), null);
  assert.equal(stepAssigneeId(PIC_ROLE_PROJECT_LEAD, undefined), null);
  assert.equal(stepAssigneeId(null, "u1"), null);
  assert.equal(stepAssigneeId("OTHER", "u1"), null);
});

test("groupSteps: gom theo nhóm, giữ thứ tự order", () => {
  const steps = [
    { id: "c", groupName: "Sản xuất", order: 3 },
    { id: "a", groupName: "Chuẩn bị", order: 1 },
    { id: "b", groupName: "Chuẩn bị", order: 2 },
    { id: "d", groupName: "Đăng", order: 4 },
  ];
  assert.deepEqual(
    groupSteps(steps).map((g) => [g.name, g.steps.map((s) => s.id)]),
    [["Chuẩn bị", ["a", "b"]], ["Sản xuất", ["c"]], ["Đăng", ["d"]]],
  );
});

test("pendingStepIds: bỏ bước đã có việc", () => {
  const steps = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(pendingStepIds(steps, ["b"]), ["a", "c"]);
  assert.deepEqual(pendingStepIds(steps, []), ["a", "b", "c"]);
  assert.deepEqual(pendingStepIds(steps, ["a", "b", "c"]), []);
});

test("selectStepsToCreate: rỗng / bước lạ / bước đã có → lỗi; hợp lệ → theo thứ tự mẫu, bỏ trùng", () => {
  const all = ["s1", "s2", "s3", "s4"];
  assert.deepEqual(selectStepsToCreate(all, [], []), { ok: false, error: MSG.noSteps });
  assert.deepEqual(selectStepsToCreate(all, [], ["s1", "x"]), { ok: false, error: MSG.stepUnknown });
  // Bấm 2 lần: lần 2 thấy bước đã có → báo tải lại, không tạo thêm.
  assert.deepEqual(selectStepsToCreate(all, ["s2"], ["s1", "s2"]), { ok: false, error: MSG.conflict });
  assert.deepEqual(selectStepsToCreate(all, ["s1"], ["s4", "s2", "s2"]), { ok: true, stepIds: ["s2", "s4"] });
});

test("appliedNotice: chỉ hiện khi dự án đã có việc từ mẫu", () => {
  assert.equal(appliedNotice("UGC Booking", 1, 0, 6), null);
  assert.equal(appliedNotice("UGC Booking", 1, 4, 6), "Dự án này đã áp UGC Booking v1 (đã có 4/6 việc)");
});

test("submitLabel: Tạo n việc / Đang tạo… / Đã đủ việc", () => {
  assert.equal(submitLabel(4, 6, false), "Tạo 4 việc");
  assert.equal(submitLabel(0, 2, false), "Tạo 0 việc");
  assert.equal(submitLabel(2, 2, true), "Đang tạo…");
  assert.equal(submitLabel(0, 0, false), "Đã đủ việc");
});

test("canSubmitApply: khoá khi thiếu Epic, tích 0 việc, đủ việc, bị chặn, đang gửi, ngày sai", () => {
  const ok = { epicId: "e1", selectedCount: 2, pendingCount: 6, startDate: "2026-12-09", blocked: false, submitting: false };
  assert.equal(canSubmitApply(ok), true);
  assert.equal(canSubmitApply({ ...ok, epicId: "" }), false);
  assert.equal(canSubmitApply({ ...ok, selectedCount: 0 }), false);
  assert.equal(canSubmitApply({ ...ok, pendingCount: 0 }), false);
  assert.equal(canSubmitApply({ ...ok, blocked: true }), false);
  assert.equal(canSubmitApply({ ...ok, submitting: true }), false);
  assert.equal(canSubmitApply({ ...ok, startDate: "" }), false);
  assert.equal(canSubmitApply({ ...ok, startDate: "2026-02-30" }), false);
});

test("stepDescriptionHtml: mô tả bước + dòng nguồn mẫu, có thoát HTML", () => {
  assert.equal(stepDescriptionHtml("Chốt brief", "UGC Booking", 1), "<p>Chốt brief</p><p>Tạo từ mẫu UGC Booking v1</p>");
  assert.equal(stepDescriptionHtml("  ", "UGC Booking", 2), "<p>Tạo từ mẫu UGC Booking v2</p>");
  assert.equal(stepDescriptionHtml(null, "A<b>", 1), "<p>Tạo từ mẫu A&lt;b&gt; v1</p>");
});

test("filterTemplatesByCategory: Tất cả → mọi mẫu; giá trị cụ thể → không hiện mẫu chưa gắn", () => {
  const list = [
    { id: "a", serviceCategoryId: "ugc" },
    { id: "b", serviceCategoryId: null },
    { id: "c", serviceCategoryId: "kol" },
  ];
  assert.deepEqual(filterTemplatesByCategory(list, ALL_CATEGORIES).map((t) => t.id), ["a", "b", "c"]);
  assert.deepEqual(filterTemplatesByCategory(list, "ugc").map((t) => t.id), ["a"]);
  assert.deepEqual(filterTemplatesByCategory(list, "none").map((t) => t.id), []);
});

test("defaultEpicId / formatYmd", () => {
  assert.equal(defaultEpicId([{ id: "e1" }, { id: "e2" }]), "e1");
  assert.equal(defaultEpicId([]), "");
  assert.equal(formatYmd("2026-12-09"), "09/12/2026");
});

test("seed UGC Booking v1: 3 nhóm, 6 việc, hạn tăng dần ≥ 0, PIC Phụ trách dự án, stepKey không trùng", () => {
  const s = UGC_BOOKING_V1;
  assert.equal(s.name, "UGC Booking");
  assert.equal(s.version, 1);
  assert.deepEqual(s.steps.map((x) => x.title), ["Brief", "Shortlist creator", "Sample", "Duyệt sample", "Đăng bài", "Báo cáo"]);
  assert.deepEqual(s.steps.map((x) => x.offsetDays), [1, 3, 7, 9, 12, 19]);
  assert.deepEqual([...new Set(s.steps.map((x) => x.groupName))], ["Chuẩn bị", "Sản xuất", "Đăng & báo cáo"]);
  assert.ok(s.steps.every((x) => x.picRole === PIC_ROLE_PROJECT_LEAD));
  for (const t of PROCESS_TEMPLATE_SEEDS) {
    assert.equal(new Set(t.steps.map((x) => x.stepKey)).size, t.steps.length);
    assert.ok(t.steps.every((x) => Number.isInteger(x.offsetDays) && x.offsetDays >= 0));
  }
});

test("isTemplateApplyConflict: chỉ trùng (dự án, bước) mới là 'mẫu vừa được áp'", () => {
  assert.equal(isTemplateApplyConflict({ target: ["projectId", "stepId"] }), true);
  assert.equal(isTemplateApplyConflict({ target: "project_template_application_projectId_stepId_key" }), true);
  assert.equal(isTemplateApplyConflict({ target: ["workItemId"] }), false);
  assert.equal(isTemplateApplyConflict({ target: ["spaceId", "taskNumber"] }), false);
  assert.equal(isTemplateApplyConflict({ target: ["customerId", "workItemId"] }), false);
  assert.equal(isTemplateApplyConflict(undefined), false);
  assert.equal(isTemplateApplyConflict({}), false);
});

test("customerOptionLabel (OGS-114): 'Tên · CUSxxx', chưa có mã → chỉ tên", () => {
  assert.equal(customerOptionLabel({ name: "Công ty A", code: "CUS001" }), "Công ty A · CUS001");
  assert.equal(customerOptionLabel({ name: "Công ty B", code: null }), "Công ty B");
  assert.equal(customerOptionLabel({ name: "Công ty C", code: "" }), "Công ty C");
});

test("customerProjectsHref (OGS-114): hồ sơ khách ở space CRM của khách, tab Dự án & Việc", () => {
  assert.equal(customerProjectsHref({ id: "c1", spaceId: "s1" }), "/spaces/s1/customers/c1?tab=work");
  assert.equal(customerProjectsHref({ id: "c 2", spaceId: "s/1" }), "/spaces/s%2F1/customers/c%202?tab=work");
  // Tab phải là tab thật của hồ sơ khách (người không xem được Tài chính vẫn có tab này).
  assert.ok(visibleCustomerProfileTabs(false).some((t) => t.key === CUSTOMER_PROJECTS_TAB));
});

test("OGS-131 defaultPicId: người phụ trách khách → người đang áp mẫu → trống; không bao giờ lấy người khác", () => {
  assert.equal(defaultPicId({ customerOwnerId: "trang", applierId: "anna" }), "trang");
  assert.equal(defaultPicId({ customerOwnerId: null, applierId: "anna" }), "anna");
  assert.equal(defaultPicId({ customerOwnerId: undefined, applierId: undefined }), null);
  assert.equal(defaultPicId({ customerOwnerId: "", applierId: "" }), null);
});

test("OGS-131 stepsMissingPic: chỉ bước 'Phụ trách' đang tích mà chưa có PIC", () => {
  const steps = [
    { id: "a", picRole: PIC_ROLE_PROJECT_LEAD },
    { id: "b", picRole: PIC_ROLE_PROJECT_LEAD },
    { id: "c", picRole: null },
  ];
  assert.deepEqual(stepsMissingPic(steps, ["a", "b", "c"], { a: "trang", b: "", c: "" }), ["b"]);
  // Bước chưa có PIC nhưng bỏ tích → không chặn; bước không cần PIC → không chặn.
  assert.deepEqual(stepsMissingPic(steps, ["a", "c"], { a: "trang" }), []);
  assert.deepEqual(stepsMissingPic(steps, ["a", "b"], {}), ["a", "b"]);
});

test("OGS-131 initialAssignees / applyBulkPic: PIC mặc định từng dòng, đổi hàng loạt chỉ các dòng chọn", () => {
  const steps = [
    { id: "a", picRole: PIC_ROLE_PROJECT_LEAD, existing: null },
    { id: "b", picRole: null, existing: null },
    { id: "c", picRole: PIC_ROLE_PROJECT_LEAD, existing: { code: "CRM-1" } },
  ];
  assert.deepEqual(initialAssignees(steps, "trang"), { a: "trang", b: "" });
  assert.deepEqual(initialAssignees(steps, null), { a: "", b: "" });
  assert.deepEqual(applyBulkPic({ a: "trang", b: "" }, ["a", "b"], "toan"), { a: "toan", b: "toan" });
  assert.deepEqual(applyBulkPic({ a: "trang", b: "" }, ["b"], "toan"), { a: "trang", b: "toan" });
});

test("OGS-131 resolveStepAssignee: chọn từng dòng → ô PIC chung → mặc định theo vai trò", () => {
  const base = { stepId: "a", picRole: PIC_ROLE_PROJECT_LEAD, defaultLeadId: "trang" };
  assert.equal(resolveStepAssignee({ ...base, assignees: { a: "toan" } }), "toan");
  // Chọn "Chưa giao" cho dòng → để trống, không lấy mặc định.
  assert.equal(resolveStepAssignee({ ...base, assignees: { a: "" } }), null);
  assert.equal(resolveStepAssignee({ ...base, assignees: { a: null } }), null);
  assert.equal(resolveStepAssignee({ ...base, assignees: { b: "toan" }, picId: "anna" }), "anna");
  assert.equal(resolveStepAssignee({ ...base, picId: null }), null);
  assert.equal(resolveStepAssignee(base), "trang");
  assert.equal(resolveStepAssignee({ ...base, picRole: null }), null);
  assert.equal(resolveStepAssignee({ ...base, picRole: null, assignees: { a: "toan" } }), "toan");
});

test("OGS-131 defaultEpicChoice: nhóm trùng tên mẫu → nhóm đó; không có → Tạo nhóm việc mới; không tạo được → nhóm đầu", () => {
  const epics = [
    { id: "e1", title: "Setup" },
    { id: "e2", title: "E-commerce · Vận hành tuần " },
  ];
  assert.equal(defaultEpicChoice(epics, "e-commerce · vận hành tuần", true), "e2");
  assert.equal(defaultEpicChoice(epics, "UGC Booking", true), NEW_EPIC);
  assert.equal(defaultEpicChoice(epics, "UGC Booking", false), "e1");
  assert.equal(defaultEpicChoice([], "UGC Booking", true), NEW_EPIC);
  assert.equal(defaultEpicChoice([], "UGC Booking", false), "");
});
