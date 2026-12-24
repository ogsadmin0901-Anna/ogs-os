import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AREA_SPACE_KEY,
  EMPTY_TASK_TARGET,
  TASK_AREA_MSG,
  WORK_AREAS,
  allowedAreas,
  displayAreaOf,
  formAreaSpaces,
  homeSpaceIdOf,
  areaFieldsOf,
  areaOfSpace,
  cleanBrandName,
  hrFinGroupOf,
  isFinanceCreator,
  isFinanceTaskReadOnly,
  isFreshIdempotency,
  normalizeIdempotencyKey,
  pickAreaSpace,
  sameBrandName,
  spaceTypeForArea,
  targetDraftProblem,
  targetProblem,
  withArea,
  withCustomer,
  withSpace,
  workspaceFor,
  FINANCE_SPACE_KEY,
  areaSpaceWhere,
  isFinanceSpace,
  isHrFinStyle,
} from "./task-area-model";

test("Không gian theo vai trò (spec mục 8, AC6)", () => {
  assert.deepEqual(allowedAreas({ isAdmin: true, roleKeys: [] }), ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL"]);
  // OGS-235 (Anna 24/12, thay OGS-201 ở phần tạo): CEO / Admin tạo được việc ở mọi Không gian, kể cả Finance.
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_ceo"] }), ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL"]);
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_ceo", "v63_fin"] }), ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL"]);
  assert.deepEqual(allowedAreas({ isAdmin: true, roleKeys: ["v63_ceo"] }), ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL"]);
  // Staff / Manager / Sales & Operation / chưa có vai trò: Clients + Nội bộ.
  for (const keys of [["v63_staff"], ["v63_mgr"], ["v63_salesops"], ["dev"], []]) {
    assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: keys }), ["CLIENTS", "INTERNAL"], keys.join());
  }
  // Tài chính: Finance, Clients, Nội bộ. Nhân sự: People, Nội bộ (không Clients). Vai gộp: cả hai.
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_fin"] }), ["CLIENTS", "FINANCE", "INTERNAL"]);
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_ppl"] }), ["PEOPLE", "INTERNAL"]);
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_finppl"] }), ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL"]);
});

test("OGS-226 (bỏ vai cũ): chỉ đọc vai V6.3 — vai cũ không còn cho Không gian, không kéo thêm Không gian của Staff", () => {
  // Vai cũ không kèm vai V6.3 → như người chưa có vai (Clients + Nội bộ).
  for (const keys of [["ceo"], ["accountant"], ["hr_admin"], ["hr"], ["sale"], ["operation"]]) {
    assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: keys }), ["CLIENTS", "INTERNAL"], keys.join());
  }
  // Có vai V6.3 → role cũ đi kèm không đổi gì (Nhân sự + HR cũ / Operation cũ vẫn không có Clients).
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_ppl", "hr_admin"] }), ["PEOPLE", "INTERNAL"]);
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_ppl", "operation"] }), ["PEOPLE", "INTERNAL"]);
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_finppl", "operation", "accountant"] }), ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL"]);
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_salesops", "sale", "operation"] }), ["CLIENTS", "INTERNAL"]);
  // CEO cũ + Tài chính V6.3 → như Tài chính (không còn là CEO).
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["ceo", "v63_fin"] }), ["CLIENTS", "FINANCE", "INTERNAL"]);
});

test("OGS-201: CEO không kèm vai Finance, không phải Admin → việc FIN chỉ xem / duyệt", () => {
  assert.equal(isFinanceTaskReadOnly({ isAdmin: false, roleKeys: ["v63_ceo"] }), true);
  assert.equal(isFinanceTaskReadOnly({ isAdmin: false, roleKeys: ["v63_ceo", "dev"] }), true);
  assert.equal(isFinanceTaskReadOnly({ isAdmin: false, roleKeys: ["v63_ceo", "v63_fin"] }), false);
  assert.equal(isFinanceTaskReadOnly({ isAdmin: true, roleKeys: ["v63_ceo"] }), false);
  assert.equal(isFinanceTaskReadOnly({ isAdmin: false, roleKeys: ["v63_fin"] }), false);
  assert.equal(isFinanceTaskReadOnly({ isAdmin: false, roleKeys: ["v63_ppl"] }), false);
  // OGS-226: vai CEO cũ không còn được nhận là CEO.
  assert.equal(isFinanceTaskReadOnly({ isAdmin: false, roleKeys: ["ceo"] }), false);
});

test("workspace suy ra từ Không gian", () => {
  assert.equal(workspaceFor("CLIENTS", {}), "client");
  assert.equal(workspaceFor("CLIENTS", { financeCreator: true }), "finance_legal");
  assert.equal(workspaceFor("FINANCE", {}), "finance_legal");
  assert.equal(workspaceFor("PEOPLE", {}), "people");
  assert.equal(workspaceFor("INTERNAL", { spaceKey: "OGS" }), "ai_os");
  assert.equal(workspaceFor("INTERNAL", { spaceKey: " ogs " }), "ai_os");
  assert.equal(workspaceFor("INTERNAL", { spaceKey: "PRJ" }), "business");
  assert.equal(workspaceFor("INTERNAL", {}), "business");
  assert.equal(isFinanceCreator({ isAdmin: false, roleKeys: ["v63_fin"] }), true);
  assert.equal(isFinanceCreator({ isAdmin: false, roleKeys: ["v63_finppl"] }), true);
  assert.equal(isFinanceCreator({ isAdmin: false, roleKeys: ["v63_fin", "v63_ceo"] }), false);
  assert.equal(isFinanceCreator({ isAdmin: true, roleKeys: ["v63_fin"] }), false);
  // OGS-226: Kế toán cũ không kèm vai Tài chính V6.3 → không còn là người tạo việc Tài chính.
  assert.equal(isFinanceCreator({ isAdmin: false, roleKeys: ["accountant"] }), false);
});

test("Không gian suy từ space (đường tạo cũ + gán dữ liệu cũ)", () => {
  assert.equal(areaOfSpace({ spaceType: "CRM" }), "CLIENTS");
  assert.equal(areaOfSpace({ spaceType: "HR_FIN", opsGroup: "HR" }), "PEOPLE");
  assert.equal(areaOfSpace({ spaceType: "HR_FIN", opsGroup: "FIN", typeName: "Việc HR" }), "FINANCE");
  assert.equal(areaOfSpace({ spaceType: "HR_FIN", typeName: "Việc HR" }), "PEOPLE");
  assert.equal(areaOfSpace({ spaceType: "HR_FIN", typeName: "Việc định kỳ" }), "FINANCE");
  assert.equal(areaOfSpace({ spaceType: "SCRUM" }), "INTERNAL");
  assert.equal(areaOfSpace({ spaceType: "DISCOVERY" }), "INTERNAL");
  assert.equal(areaOfSpace({ spaceType: null }), "INTERNAL");
  assert.deepEqual(areaFieldsOf({ spaceType: "SCRUM", spaceKey: "OGS" }), { area: "INTERNAL", workspace: "ai_os" });
  assert.deepEqual(areaFieldsOf({ spaceType: "CRM", financeCreator: true }), { area: "CLIENTS", workspace: "finance_legal" });
  assert.equal(spaceTypeForArea("CLIENTS"), "CRM");
  assert.equal(spaceTypeForArea("PEOPLE"), "HR_FIN");
  assert.equal(spaceTypeForArea("INTERNAL"), "SCRUM");
  assert.equal(hrFinGroupOf("PEOPLE"), "HR");
  assert.equal(hrFinGroupOf("FINANCE"), "FIN");
  assert.equal(hrFinGroupOf("CLIENTS"), null);
});

test("chọn space theo Không gian", () => {
  assert.deepEqual(pickAreaSpace("INTERNAL", [], null), { error: TASK_AREA_MSG.noInternalSpace });
  assert.deepEqual(pickAreaSpace("FINANCE", [], "x"), { error: TASK_AREA_MSG.noHrFinSpace });
  assert.deepEqual(pickAreaSpace("PEOPLE", ["a"], null), { spaceId: "a" });
  assert.deepEqual(pickAreaSpace("INTERNAL", ["a", "b"], null), { error: TASK_AREA_MSG.spaceRequired });
  assert.deepEqual(pickAreaSpace("INTERNAL", ["a", "b"], "b"), { spaceId: "b" });
  assert.deepEqual(pickAreaSpace("INTERNAL", ["a", "b"], "c"), { error: TASK_AREA_MSG.spaceNotInArea });
});

// ---------- OGS-243: 4 Không gian, mỗi nhóm đúng 1 space ở hộp Tạo việc ----------

const SPACES = [
  { id: "prj", key: "PRJ" },
  { id: "ogs", key: "OGS" },
  { id: "pep", key: "pep" },
  { id: "fin", key: "FIN" },
];

test("OGS-243: thứ tự Không gian Khách hàng · Tài chính · Nhân sự · OS; 1 nút = 1 space theo mã (Clients · Finance · People · OGS OS)", () => {
  assert.deepEqual([...WORK_AREAS], ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL"]);
  assert.deepEqual(AREA_SPACE_KEY, { CLIENTS: "CRM", FINANCE: "FIN", PEOPLE: "PEP", INTERNAL: "OGS" });
});

test("OGS-243: hộp Tạo việc — mỗi Không gian chỉ còn đúng space của nó (không còn bước Nơi lưu)", () => {
  assert.deepEqual(formAreaSpaces("INTERNAL", SPACES).map((s) => s.id), ["ogs"]);
  // Mã space không phân biệt hoa thường / khoảng trắng.
  assert.deepEqual(formAreaSpaces("PEOPLE", SPACES).map((s) => s.id), ["pep"]);
  assert.deepEqual(formAreaSpaces("FINANCE", SPACES).map((s) => s.id), ["fin"]);
  assert.deepEqual(formAreaSpaces("CLIENTS", [{ id: "c1", key: "CRM" }, { id: "c2", key: "CRM2" }]).map((s) => s.id), ["c1"]);
  // Ảnh Anna 15:23: space Finance (loại CRM) không còn hiện ở nút Khách hàng; Khách hàng không lọt vào Tài chính.
  const crmTyped = [{ id: "clients", key: "CRM" }, { id: "finance", key: "FIN" }];
  assert.deepEqual(formAreaSpaces("CLIENTS", crmTyped).map((s) => s.id), ["clients"]);
  assert.deepEqual(formAreaSpaces("FINANCE", crmTyped).map((s) => s.id), ["finance"]);
  assert.deepEqual(formAreaSpaces("CLIENTS", [{ id: "finance", key: "FIN" }]), []);
  // Không là thành viên space OGS OS → không có nơi lưu (không lấy space dự án khác).
  assert.deepEqual(formAreaSpaces("INTERNAL", [{ id: "prj", key: "PRJ" }]), []);
});

test("OGS-243: máy chủ không nhận space → tự chọn space riêng của Không gian khi có nhiều space", () => {
  assert.equal(homeSpaceIdOf("INTERNAL", SPACES), "ogs");
  assert.equal(homeSpaceIdOf("PEOPLE", SPACES), "pep");
  assert.equal(homeSpaceIdOf("FINANCE", SPACES), "fin");
  assert.equal(homeSpaceIdOf("FINANCE", [{ id: "hrf", key: "HRF" }]), null);
  assert.deepEqual(pickAreaSpace("INTERNAL", ["prj", "ogs"], null, "ogs"), { spaceId: "ogs" });
  assert.deepEqual(pickAreaSpace("PEOPLE", ["fin", "pep"], null, "pep"), { spaceId: "pep" });
  // Gửi space khác vẫn được nếu được phép (API / đường tạo cũ).
  assert.deepEqual(pickAreaSpace("INTERNAL", ["prj", "ogs"], "prj", "ogs"), { spaceId: "prj" });
  // Space riêng không nằm trong danh sách → bắt chọn như cũ.
  assert.deepEqual(pickAreaSpace("INTERNAL", ["prj", "abc"], null, "ogs"), { error: TASK_AREA_MSG.spaceRequired });
});

test("OGS-243: việc cũ ghi OS (Nội bộ) mà nằm ở space People hiện là Nhân sự — chỉ đổi chữ", () => {
  assert.equal(displayAreaOf("INTERNAL", "PEP"), "PEOPLE");
  assert.equal(displayAreaOf(null, "pep"), "PEOPLE");
  assert.equal(displayAreaOf("INTERNAL", "OGS"), "INTERNAL");
  assert.equal(displayAreaOf("CLIENTS", "PEP"), "CLIENTS");
  assert.equal(displayAreaOf("FINANCE", "FIN"), "FINANCE");
  assert.equal(displayAreaOf(null, "OGS"), null);
});

test("chuỗi Khách → Nhãn (AC1, mục 9)", () => {
  const brand = { customerId: "c1", archived: false };
  assert.equal(targetProblem({ area: "CLIENTS" }), TASK_AREA_MSG.customerRequired);
  assert.equal(targetProblem({ area: "CLIENTS", customerId: "c1" }), TASK_AREA_MSG.brandRequired);
  assert.equal(targetProblem({ area: "CLIENTS", customerId: "c1", brandId: "b1", brand }), null);
  assert.equal(targetProblem({ area: "CLIENTS", customerId: "c2", brandId: "b1", brand }), TASK_AREA_MSG.brandNotOfCustomer);
  assert.equal(targetProblem({ area: "CLIENTS", customerId: "c1", brandId: "b1", brand: null }), TASK_AREA_MSG.brandNotOfCustomer);
  assert.equal(targetProblem({ area: "CLIENTS", customerId: "c1", brandId: "b1", brand: { ...brand, archived: true } }), TASK_AREA_MSG.brandArchived);
  // Finance / People / Nội bộ: không chọn khách vẫn lưu được; gửi khách thì bị chặn.
  assert.equal(targetProblem({ area: "FINANCE" }), null);
  assert.equal(targetProblem({ area: "PEOPLE" }), null);
  assert.equal(targetProblem({ area: "INTERNAL" }), null);
  assert.equal(targetProblem({ area: "INTERNAL", customerId: "c1" }), TASK_AREA_MSG.customerOnlyClients);
  // Việc Clients cũ chưa có Nhãn: sửa không bắt chọn, trừ khi đổi khách.
  assert.equal(targetProblem({ area: "CLIENTS", customerId: "c1", editing: { customerChanged: false } }), null);
  assert.equal(targetProblem({ area: "CLIENTS", customerId: "c1", editing: { customerChanged: true } }), TASK_AREA_MSG.brandRequired);
});

test("form: đổi Khách xoá Nhãn, Dự án, Dịch vụ; đổi Không gian xoá hết phía dưới (AC2)", () => {
  const full = { area: "CLIENTS" as const, spaceId: "s", customerId: "c1", brandId: "b", projectId: "p", serviceId: "sv" };
  assert.deepEqual(withCustomer(full, "c2"), { area: "CLIENTS", spaceId: "s", customerId: "c2", brandId: "", projectId: "", serviceId: "" });
  assert.equal(withCustomer(full, "c1"), full);
  assert.deepEqual(withSpace(full, "s2"), { ...EMPTY_TASK_TARGET, area: "CLIENTS", spaceId: "s2" });
  assert.deepEqual(withArea(full, "INTERNAL"), { ...EMPTY_TASK_TARGET, area: "INTERNAL" });
  assert.equal(targetDraftProblem({ ...EMPTY_TASK_TARGET }), TASK_AREA_MSG.areaRequired);
  assert.equal(targetDraftProblem({ ...EMPTY_TASK_TARGET, area: "CLIENTS", spaceId: "s" }), TASK_AREA_MSG.customerRequired);
  assert.equal(targetDraftProblem({ ...EMPTY_TASK_TARGET, area: "CLIENTS", spaceId: "s", customerId: "c" }), TASK_AREA_MSG.brandRequired);
  assert.equal(targetDraftProblem(full), null);
  assert.equal(targetDraftProblem({ ...EMPTY_TASK_TARGET, area: "PEOPLE", spaceId: "h" }), null);
});

test("khoá chống trùng", () => {
  assert.equal(normalizeIdempotencyKey(undefined), null);
  assert.equal(normalizeIdempotencyKey("  "), null);
  assert.equal(normalizeIdempotencyKey(" abc-123_x:y.z "), "abc-123_x:y.z");
  assert.equal(normalizeIdempotencyKey("có dấu"), "invalid");
  assert.equal(normalizeIdempotencyKey("x".repeat(101)), "invalid");
  assert.equal(normalizeIdempotencyKey(12), "invalid");
  const now = new Date("2026-12-19T10:00:00Z");
  assert.equal(isFreshIdempotency(new Date("2026-12-18T10:00:01Z"), now), true);
  assert.equal(isFreshIdempotency(new Date("2026-12-18T10:00:00Z"), now), false);
});

test("tên nhãn", () => {
  assert.deepEqual(cleanBrandName("  Nhãn   A "), { name: "Nhãn A" });
  assert.deepEqual(cleanBrandName(""), { error: TASK_AREA_MSG.brandNameRequired });
  assert.deepEqual(cleanBrandName("x".repeat(121)), { error: TASK_AREA_MSG.brandNameTooLong });
  assert.equal(sameBrandName("Nhãn  A", "nhãn a"), true);
  assert.equal(sameBrandName("A", "B"), false);
});

test("form: lựa chọn ban đầu", async () => {
  const { initialTaskTarget, autoSpaceId } = await import("./task-area-model");
  const areas = [
    { area: "CLIENTS" as const, spaces: [{ id: "crm" }] },
    { area: "INTERNAL" as const, spaces: [{ id: "a" }, { id: "b" }] },
  ];
  // Hồ sơ khách: Clients + khách điền sẵn.
  assert.deepEqual(initialTaskTarget(areas, { area: "CLIENTS", spaceId: "crm", customerId: "c1" }), { ...EMPTY_TASK_TARGET, area: "CLIENTS", spaceId: "crm", customerId: "c1" });
  // Đang ở space dự án b → Nội bộ + b.
  assert.deepEqual(initialTaskTarget(areas, { spaceId: "b" }), { ...EMPTY_TASK_TARGET, area: "INTERNAL", spaceId: "b" });
  // Không gợi ý, nhiều Không gian → để trống.
  assert.deepEqual(initialTaskTarget(areas, {}), EMPTY_TASK_TARGET);
  // Không gian gợi ý ngoài quyền → bỏ qua.
  assert.deepEqual(initialTaskTarget(areas, { area: "FINANCE" }), EMPTY_TASK_TARGET);
  // 1 Không gian, 1 space → tự chọn.
  assert.deepEqual(initialTaskTarget([{ area: "PEOPLE", spaces: [{ id: "h" }] }], {}), { ...EMPTY_TASK_TARGET, area: "PEOPLE", spaceId: "h" });
  assert.equal(autoSpaceId([{ id: "x" }]), "x");
  assert.equal(autoSpaceId([]), "");
});

test("OGS-235 lỗi 1: nút Tài chính trỏ thẳng space Finance (mã FIN) bất kể loại space", () => {
  assert.equal(FINANCE_SPACE_KEY, "FIN");
  // Space Finance thật đang có loại CRM → vẫn là nơi lưu việc Finance; space HR & FIN cũ vẫn nhận (API / đường tạo cũ).
  assert.equal(isFinanceSpace({ type: "CRM", key: "FIN" }), true);
  assert.equal(isFinanceSpace({ type: "CRM", key: " fin " }), true);
  assert.equal(isFinanceSpace({ type: "HR_FIN", key: "HRF" }), true);
  assert.equal(isFinanceSpace({ type: "CRM", key: "CRM" }), false);
  assert.equal(isFinanceSpace({ type: "SCRUM", key: "FINX" }), false);
  assert.deepEqual(areaSpaceWhere("FINANCE"), { OR: [{ type: "HR_FIN" }, { key: { equals: "FIN", mode: "insensitive" } }] });
  // Các Không gian khác: đúng loại space hoặc space có mã riêng của Không gian (OGS-243).
  assert.deepEqual(areaSpaceWhere("CLIENTS"), { OR: [{ type: "CRM" }, { key: { equals: "CRM", mode: "insensitive" } }] });
  assert.deepEqual(areaSpaceWhere("PEOPLE"), { OR: [{ type: "HR_FIN" }, { key: { equals: "PEP", mode: "insensitive" } }] });
  assert.deepEqual(areaSpaceWhere("INTERNAL"), { OR: [{ type: "SCRUM" }, { key: { equals: "OGS", mode: "insensitive" } }] });
  // Loại "Việc FIN" / Nhóm FIN chỉ khi space thật là HR & FIN; space Finance loại CRM tạo như việc thường (loại Task).
  assert.equal(isHrFinStyle("FINANCE", "HR_FIN"), true);
  assert.equal(isHrFinStyle("FINANCE", "CRM"), false);
  assert.equal(isHrFinStyle("CLIENTS", "HR_FIN"), false);
});
