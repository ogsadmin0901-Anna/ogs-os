import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_TASK_TARGET,
  TASK_AREA_MSG,
  allowedAreas,
  areaFieldsOf,
  areaOfSpace,
  cleanBrandName,
  hrFinGroupOf,
  isFinanceCreator,
  isFinanceTaskReadOnly,
  isFreshIdempotency,
  normalizeIdempotencyKey,
  pickAreaSpace,
  pickPrivateLevel,
  sameBrandName,
  spaceTypeForArea,
  targetDraftProblem,
  targetProblem,
  withArea,
  withCustomer,
  withSpace,
  workspaceFor,
} from "./task-area-model";

test("Không gian theo vai trò (spec mục 8, AC6)", () => {
  assert.deepEqual(allowedAreas({ isAdmin: true, roleKeys: [] }), ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL"]);
  // OGS-201 (bảng quyền mục 8): CEO (cũ / V6.3) không tạo việc FIN — chỉ xem / duyệt; có thêm vai Finance thì được.
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["ceo"] }), ["CLIENTS", "PEOPLE", "INTERNAL"]);
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_ceo"] }), ["CLIENTS", "PEOPLE", "INTERNAL"]);
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["ceo", "accountant"] }), ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL"]);
  assert.deepEqual(allowedAreas({ isAdmin: true, roleKeys: ["ceo"] }), ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL"]);
  // Staff / Manager / chưa có vai trò: Clients + Nội bộ.
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["staff"] }), ["CLIENTS", "INTERNAL"]);
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: [] }), ["CLIENTS", "INTERNAL"]);
  // Kế toán: Finance, Clients, Nội bộ.
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["accountant"] }), ["CLIENTS", "FINANCE", "INTERNAL"]);
  // HR Admin: People, Nội bộ (không Clients).
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["hr_admin"] }), ["PEOPLE", "INTERNAL"]);
  // Nhiều vai trò → gộp.
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["hr_admin", "sale"] }), ["CLIENTS", "PEOPLE", "INTERNAL"]);
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["hr_admin", "accountant"] }), ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL"]);
});

test("OGS-201: CEO không kèm vai Finance, không phải Admin → việc FIN chỉ xem / duyệt", () => {
  assert.equal(isFinanceTaskReadOnly({ isAdmin: false, roleKeys: ["ceo"] }), true);
  assert.equal(isFinanceTaskReadOnly({ isAdmin: false, roleKeys: ["v63_ceo", "dev"] }), true);
  assert.equal(isFinanceTaskReadOnly({ isAdmin: false, roleKeys: ["ceo", "v63_fin"] }), false);
  assert.equal(isFinanceTaskReadOnly({ isAdmin: true, roleKeys: ["ceo"] }), false);
  assert.equal(isFinanceTaskReadOnly({ isAdmin: false, roleKeys: ["accountant"] }), false);
  assert.equal(isFinanceTaskReadOnly({ isAdmin: false, roleKeys: ["hr_admin"] }), false);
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
  assert.equal(isFinanceCreator({ isAdmin: false, roleKeys: ["accountant"] }), true);
  assert.equal(isFinanceCreator({ isAdmin: false, roleKeys: ["accountant", "ceo"] }), false);
  assert.equal(isFinanceCreator({ isAdmin: true, roleKeys: ["accountant"] }), false);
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

test("tên nhãn + mức riêng tư", () => {
  assert.deepEqual(cleanBrandName("  Nhãn   A "), { name: "Nhãn A" });
  assert.deepEqual(cleanBrandName(""), { error: TASK_AREA_MSG.brandNameRequired });
  assert.deepEqual(cleanBrandName("x".repeat(121)), { error: TASK_AREA_MSG.brandNameTooLong });
  assert.equal(sameBrandName("Nhãn  A", "nhãn a"), true);
  assert.equal(sameBrandName("A", "B"), false);
  assert.equal(pickPrivateLevel([]), null);
  assert.equal(pickPrivateLevel([{ id: "a", sortOrder: 0, memberCount: 1, isMember: false }]), null);
  assert.equal(
    pickPrivateLevel([
      { id: "a", sortOrder: 0, memberCount: 5, isMember: true },
      { id: "b", sortOrder: 1, memberCount: 2, isMember: true },
      { id: "c", sortOrder: 2, memberCount: 2, isMember: true },
      { id: "d", sortOrder: 3, memberCount: 1, isMember: false },
    ]),
    "c",
  );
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
