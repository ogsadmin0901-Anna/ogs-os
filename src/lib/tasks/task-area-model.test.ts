import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  AREA_SPACE_KEY,
  EMPTY_TASK_TARGET,
  TASK_AREA_MSG,
  WORK_AREAS,
  allowedAreas,
  ceoOpensArea,
  displayAreaOf,
  formAreaSpaces,
  homeSpaceIdOf,
  noSpaceMessage,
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
  withoutClientsOnlyTargets,
  withArea,
  withCustomer,
  withSpace,
  workspaceFor,
} from "./task-area-model";

test("Không gian theo vai trò (spec mục 8, AC6)", () => {
  assert.deepEqual(allowedAreas({ isAdmin: true, roleKeys: [] }), ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL", "GENERAL"]);
  // OGS-201 (bảng quyền mục 8): CEO không tạo việc FIN — chỉ xem / duyệt; có thêm vai Finance thì được.
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_ceo"] }), ["CLIENTS", "PEOPLE", "INTERNAL", "GENERAL"]);
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_ceo", "v63_fin"] }), ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL", "GENERAL"]);
  assert.deepEqual(allowedAreas({ isAdmin: true, roleKeys: ["v63_ceo"] }), ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL", "GENERAL"]);
  // Staff / Manager / vai đã bỏ Kinh doanh & Vận hành (OGS-272 — như Manager) / chưa có vai trò: Clients + Nội bộ.
  for (const keys of [["v63_staff"], ["v63_mgr"], ["v63_salesops"], ["dev"], []]) {
    assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: keys }), ["CLIENTS", "INTERNAL", "GENERAL"], keys.join());
  }
  // Tài chính: Finance, Clients, Nội bộ. Nhân sự: People, Nội bộ (không Clients). Vai gộp: cả hai.
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_fin"] }), ["CLIENTS", "FINANCE", "INTERNAL", "GENERAL"]);
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_ppl"] }), ["PEOPLE", "INTERNAL", "GENERAL"]);
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_finppl"] }), ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL", "GENERAL"]);
});

test("OGS-226 (bỏ vai cũ): chỉ đọc vai V6.3 — vai cũ không còn cho Không gian, không kéo thêm Không gian của Staff", () => {
  // Vai cũ không kèm vai V6.3 → như người chưa có vai (Clients + Nội bộ).
  for (const keys of [["ceo"], ["accountant"], ["hr_admin"], ["hr"], ["sale"], ["operation"]]) {
    assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: keys }), ["CLIENTS", "INTERNAL", "GENERAL"], keys.join());
  }
  // Có vai V6.3 → role cũ đi kèm không đổi gì (Nhân sự + HR cũ / Operation cũ vẫn không có Clients).
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_ppl", "hr_admin"] }), ["PEOPLE", "INTERNAL", "GENERAL"]);
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_ppl", "operation"] }), ["PEOPLE", "INTERNAL", "GENERAL"]);
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_finppl", "operation", "accountant"] }), ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL", "GENERAL"]);
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_salesops", "sale", "operation"] }), ["CLIENTS", "INTERNAL", "GENERAL"]);
  // CEO cũ + Tài chính V6.3 → như Tài chính (không còn là CEO).
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["ceo", "v63_fin"] }), ["CLIENTS", "FINANCE", "INTERNAL", "GENERAL"]);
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
  assert.deepEqual([...WORK_AREAS], ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL", "GENERAL"]);
  assert.deepEqual(AREA_SPACE_KEY, { CLIENTS: "CRM", FINANCE: "FIN", PEOPLE: "PEP", INTERNAL: "OGS", GENERAL: "GEN" });
});

test("OGS-355: Không gian General ↔ space GEN (mẫu Đơn giản — SIMPLE), workspace general, mọi vai chọn được", () => {
  assert.deepEqual(formAreaSpaces("GENERAL", [...SPACES, { id: "gen", key: "gen " }]).map((s) => s.id), ["gen"]);
  assert.equal(homeSpaceIdOf("GENERAL", [{ id: "x", key: "XYZ" }, { id: "gen", key: "GEN" }]), "gen");
  assert.equal(areaOfSpace({ spaceType: "SIMPLE" }), "GENERAL");
  assert.equal(spaceTypeForArea("GENERAL"), "SIMPLE");
  assert.equal(workspaceFor("GENERAL", { spaceKey: "GEN" }), "general");
  assert.deepEqual(areaFieldsOf({ spaceType: "SIMPLE", spaceKey: "GEN" }), { area: "GENERAL", workspace: "general" });
  assert.equal(noSpaceMessage("GENERAL"), TASK_AREA_MSG.noGeneralSpace);
  for (const roleKeys of [[], ["v63_staff"], ["v63_mgr"], ["v63_fin"], ["v63_ppl"], ["v63_finppl"], ["v63_ceo"]]) {
    assert.ok(allowedAreas({ isAdmin: false, roleKeys }).includes("GENERAL"), roleKeys.join() || "chưa có vai");
  }
  // General không thuộc nhóm CEO mở không cần thành viên (xem theo thành viên space như OS).
  assert.equal(ceoOpensArea({ isAdmin: false, roleKeys: ["v63_ceo"] }, "GENERAL"), false);
  // Việc General không gắn khách / nhãn khi sửa (như Không gian khác Khách hàng).
  assert.equal(targetProblem({ area: "GENERAL", customerId: "c1", editing: { customerChanged: true } }), TASK_AREA_MSG.customerOnlyClients);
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
  // OGS-354: chỉ chọn Khách, để trống Nhãn → lưu được.
  assert.equal(targetProblem({ area: "CLIENTS", customerId: "c1" }), null);
  assert.equal(targetProblem({ area: "CLIENTS", customerId: "c1", brandId: null }), null);
  assert.equal(targetProblem({ area: "CLIENTS", customerId: "c1", brandId: "b1", brand }), null);
  assert.equal(targetProblem({ area: "CLIENTS", customerId: "c2", brandId: "b1", brand }), TASK_AREA_MSG.brandNotOfCustomer);
  assert.equal(targetProblem({ area: "CLIENTS", customerId: "c1", brandId: "b1", brand: null }), TASK_AREA_MSG.brandNotOfCustomer);
  assert.equal(targetProblem({ area: "CLIENTS", customerId: "c1", brandId: "b1", brand: { ...brand, archived: true } }), TASK_AREA_MSG.brandArchived);
  // Finance / People / Nội bộ: không chọn khách vẫn lưu được.
  assert.equal(targetProblem({ area: "FINANCE" }), null);
  assert.equal(targetProblem({ area: "PEOPLE" }), null);
  assert.equal(targetProblem({ area: "INTERNAL" }), null);
  // Sửa việc ngoài Khách hàng (update-task-core): vẫn chặn đổi khách / nhãn như cũ.
  assert.equal(targetProblem({ area: "INTERNAL", customerId: "c1", editing: { customerChanged: true } }), TASK_AREA_MSG.customerOnlyClients);
  assert.equal(targetProblem({ area: "FINANCE", brandId: "b1", brand, editing: { customerChanged: false } }), TASK_AREA_MSG.customerOnlyClients);
  // Sửa việc Clients: không bắt chọn Nhãn, kể cả khi đổi khách (OGS-354 Q4).
  assert.equal(targetProblem({ area: "CLIENTS", customerId: "c1", editing: { customerChanged: false } }), null);
  assert.equal(targetProblem({ area: "CLIENTS", customerId: "c1", editing: { customerChanged: true } }), null);
  assert.equal(targetProblem({ area: "CLIENTS", editing: { customerChanged: true } }), TASK_AREA_MSG.customerRequired);
  // Sửa: Nhãn khách khác vẫn bị chặn; Nhãn đã ẩn chỉ chặn khi đổi khách.
  assert.equal(targetProblem({ area: "CLIENTS", customerId: "c2", brandId: "b1", brand, editing: { customerChanged: true } }), TASK_AREA_MSG.brandNotOfCustomer);
  assert.equal(targetProblem({ area: "CLIENTS", customerId: "c1", brandId: "b1", brand: { ...brand, archived: true }, editing: { customerChanged: true } }), TASK_AREA_MSG.brandArchived);
  assert.equal(targetProblem({ area: "CLIENTS", customerId: "c1", brandId: "b1", brand: { ...brand, archived: true }, editing: { customerChanged: false } }), null);
});

test("OGS-369 v3 (AC11, AC12): tạo việc Không gian khác Khách hàng giữ gắn khách — Nhãn tuỳ chọn, phải thuộc khách", () => {
  const brand = { customerId: "c1", archived: false };
  // FIN + khách hợp lệ (Nexhub) → được; kèm nhãn của khách → được.
  assert.equal(targetProblem({ area: "FINANCE", customerId: "c1" }), null);
  assert.equal(targetProblem({ area: "FINANCE", customerId: "c1", brandId: "b1", brand }), null);
  assert.equal(targetProblem({ area: "INTERNAL", customerId: "c1" }), null);
  assert.equal(targetProblem({ area: "PEOPLE", customerId: "c1", brandId: "", requireBrand: true }), null);
  // FIN + nhãn sai khách / nhãn không tồn tại / nhãn đã ẩn → chặn.
  assert.equal(targetProblem({ area: "FINANCE", customerId: "c2", brandId: "b1", brand }), TASK_AREA_MSG.brandNotOfCustomer);
  assert.equal(targetProblem({ area: "FINANCE", customerId: "c1", brandId: "b1", brand: null }), TASK_AREA_MSG.brandNotOfCustomer);
  assert.equal(targetProblem({ area: "FINANCE", customerId: "c1", brandId: "b1", brand: { ...brand, archived: true } }), TASK_AREA_MSG.brandArchived);
  // Có nhãn mà không có khách → chặn.
  assert.equal(targetProblem({ area: "FINANCE", brandId: "b1", brand }), TASK_AREA_MSG.customerRequired);
  // Bỏ Dịch vụ / Deal ngoài Khách hàng, giữ Khách + Nhãn.
  const fin = { area: "FINANCE" as const, title: "Thu hồi công nợ", customerId: "c1", brandId: "b1", serviceId: "sv", dealId: "d" };
  assert.deepEqual(withoutClientsOnlyTargets(fin), { area: "FINANCE", title: "Thu hồi công nợ", customerId: "c1", brandId: "b1" });
  const cli = { ...fin, area: "CLIENTS" as const };
  assert.deepEqual(withoutClientsOnlyTargets(cli), cli);
  // Hàm tạo lõi: khách đi vào plan ở mọi Không gian; ngoài Khách hàng kiểm khách bằng customerViewWhere (khách không xem được → lỗi).
  const core = readFileSync(join(__dirname, "create-task-core.ts"), "utf8");
  assert.doesNotMatch(core, /customerId: area === "CLIENTS" \? customerId : null/);
  assert.match(core, /findViewableCustomer\(session, customerId\)/);
});

test("OGS-354 AC7: việc tạo từ mẫu (Mã mẫu) vẫn bắt Nhãn", () => {
  const brand = { customerId: "c1", archived: false };
  assert.equal(targetProblem({ area: "CLIENTS", customerId: "c1", requireBrand: true }), TASK_AREA_MSG.brandRequired);
  assert.equal(targetProblem({ area: "CLIENTS", customerId: "c1", brandId: "", requireBrand: true }), TASK_AREA_MSG.brandRequired);
  assert.equal(targetProblem({ area: "CLIENTS", customerId: "c1", brandId: "b1", brand, requireBrand: true }), null);
  assert.equal(targetProblem({ area: "CLIENTS", customerId: "c2", brandId: "b1", brand, requireBrand: true }), TASK_AREA_MSG.brandNotOfCustomer);
  assert.equal(targetProblem({ area: "CLIENTS", requireBrand: true }), TASK_AREA_MSG.customerRequired);
  // Hàm tạo lõi (form, /api/v1, MCP): gửi Mã mẫu → bắt Nhãn; tạo tay → không.
  const core = readFileSync(join(__dirname, "create-task-core.ts"), "utf8");
  assert.match(core, /targetProblem\(\{[^}]*requireBrand: !!input\.templateCode/);
});

test("form: đổi Khách xoá Nhãn, Dự án, Dịch vụ; đổi Không gian xoá hết phía dưới (AC2)", () => {
  const full = { area: "CLIENTS" as const, spaceId: "s", customerId: "c1", brandId: "b", projectId: "p", serviceId: "sv" };
  assert.deepEqual(withCustomer(full, "c2"), { area: "CLIENTS", spaceId: "s", customerId: "c2", brandId: "", projectId: "", serviceId: "" });
  assert.equal(withCustomer(full, "c1"), full);
  assert.deepEqual(withSpace(full, "s2"), { ...EMPTY_TASK_TARGET, area: "CLIENTS", spaceId: "s2" });
  assert.deepEqual(withArea(full, "INTERNAL"), { ...EMPTY_TASK_TARGET, area: "INTERNAL" });
  assert.equal(targetDraftProblem({ ...EMPTY_TASK_TARGET }), TASK_AREA_MSG.areaRequired);
  assert.equal(targetDraftProblem({ ...EMPTY_TASK_TARGET, area: "CLIENTS", spaceId: "s" }), TASK_AREA_MSG.customerRequired);
  assert.equal(targetDraftProblem({ ...EMPTY_TASK_TARGET, area: "CLIENTS", spaceId: "s", customerId: "c" }), null);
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
  // OGS-291: không gợi ý, nhiều Không gian → chọn Không gian đầu tiên tạo được (Khách hàng).
  assert.deepEqual(initialTaskTarget(areas, {}), { ...EMPTY_TASK_TARGET, area: "CLIENTS", spaceId: "crm" });
  // Không gian gợi ý ngoài quyền → bỏ phần điền sẵn, chọn Không gian đầu tiên tạo được.
  assert.deepEqual(initialTaskTarget(areas, { area: "FINANCE" }), { ...EMPTY_TASK_TARGET, area: "CLIENTS", spaceId: "crm" });
  // OGS-291 AC2: đang đứng ở space không tạo được việc (không có trong danh sách) → bỏ điền sẵn, chọn Không gian đầu tiên.
  assert.deepEqual(initialTaskTarget(areas, { spaceId: "ogs", customerId: "c1" }), { ...EMPTY_TASK_TARGET, area: "CLIENTS", spaceId: "crm" });
  // Không có Không gian nào → để trống (form hiện "Chưa có Không gian nào…").
  assert.deepEqual(initialTaskTarget([], {}), EMPTY_TASK_TARGET);
  // 1 Không gian, 1 space → tự chọn.
  assert.deepEqual(initialTaskTarget([{ area: "PEOPLE", spaces: [{ id: "h" }] }], {}), { ...EMPTY_TASK_TARGET, area: "PEOPLE", spaceId: "h" });
  // Không gian rỗng không bao giờ được chọn sẵn.
  assert.deepEqual(initialTaskTarget([{ area: "INTERNAL", spaces: [] }, { area: "CLIENTS", spaces: [{ id: "crm" }] }], {}), { ...EMPTY_TASK_TARGET, area: "CLIENTS", spaceId: "crm" });
  assert.equal(autoSpaceId([{ id: "x" }]), "x");
  assert.equal(autoSpaceId([]), "");
});

test("OGS-291: form Tạo việc chỉ nhận Không gian có nơi lưu tạo được việc", async () => {
  const { creatableAreas } = await import("./task-area-model");
  // Vai Kinh doanh không thuộc space OGS OS: Không gian OS rỗng → bỏ; thứ tự giữ nguyên.
  const areas = [
    { area: "CLIENTS" as const, spaces: [{ id: "crm" }] },
    { area: "INTERNAL" as const, spaces: [] },
  ];
  assert.deepEqual(creatableAreas(areas).map((a) => a.area), ["CLIENTS"]);
  // Không tạo được ở đâu → danh sách rỗng (form giữ câu "Chưa có Không gian nào…").
  assert.deepEqual(creatableAreas([{ area: "INTERNAL", spaces: [] }]), []);
  // Máy chủ lọc trước khi trả cho form.
  const { readFileSync } = await import("node:fs");
  assert.match(readFileSync("src/actions/quick-create.ts", "utf8"), /return \{ areas: creatableAreas\(areas\) \};/);
});

test("OGS-330: chỉ vai CEO (V6.3) tạo việc ở space Khách hàng / Tài chính / Nhân sự không cần là thành viên; OS và vai khác giữ luật cũ", () => {
  const ceo = { isAdmin: false, roleKeys: ["v63_ceo"] };
  assert.equal(ceoOpensArea(ceo, "CLIENTS"), true);
  assert.equal(ceoOpensArea(ceo, "PEOPLE"), true);
  assert.equal(ceoOpensArea(ceo, "INTERNAL"), false, "OS: như Admin, vẫn theo thành viên");
  // OGS-201: CEO không kèm vai Finance không tạo việc Tài chính; có thêm vai Finance → được, không cần thành viên.
  assert.equal(ceoOpensArea(ceo, "FINANCE"), false);
  assert.equal(ceoOpensArea({ isAdmin: false, roleKeys: ["v63_ceo", "v63_fin"] }, "FINANCE"), true);
  // AC5: Finance / Commercial / People / Staff không có thêm quyền.
  for (const keys of [["v63_fin"], ["v63_mgr"], ["v63_staff"], ["v63_ppl"], ["v63_finppl"], ["ceo"], []]) {
    for (const area of WORK_AREAS) assert.equal(ceoOpensArea({ isAdmin: false, roleKeys: keys }, area), false, `${keys.join()} ${area}`);
  }
});
