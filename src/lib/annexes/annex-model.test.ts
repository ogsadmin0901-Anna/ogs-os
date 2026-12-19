import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ANNEX_MSG,
  ANNEX_STEPS,
  ISSUED_CONTRACT_STATUS,
  PROJECT_NAME_MAX,
  annexAbilities,
  annexActorOf,
  annexCan,
  annexDto,
  annexIssueDecision,
  annexStepProblem,
  annexWrongStatusMessage,
  cleanSignFileUrl,
  contractEditProblem,
  contractIssueDecision,
  issuedProjectName,
  parseAnnexDraftBody,
  parseContractIssueBody,
  parseSignedFileBody,
  preSignTaskWhere,
  submitProblem,
  type AnnexRowSource,
} from "./annex-model";
import { CONTRACT_STATUSES } from "@/lib/finance/finance-catalog";
import { projectCreateInputOf } from "@/lib/projects/project-api-model";
import { targetDraftProblem } from "@/lib/tasks/task-area-model";

// OGS-177 — luật thuần của Phụ lục V6.3 + Cấp PRJ. Phần khoá DB (cấp 2 lần / song song chỉ 1 PRJ) chạy ở annex-store.db.test.ts.

const actor = (o: Partial<Parameters<typeof annexActorOf>[0]> = {}) =>
  annexActorOf({ userId: "u1", ceoScope: false, isBot: false, financeView: false, financeManage: false, ...o });
const finance = actor({ financeManage: true });
const financeViewer = actor({ financeView: true });
const ceo = actor({ ceoScope: true });
const staff = actor();
const bot = actor({ isBot: true, ceoScope: true, financeManage: true });

test("AC6: người không phải CEO không duyệt được phụ lục; Finance soạn / trình / tải file ký / cấp PRJ; CEO dự phòng mọi bước", () => {
  assert.equal(annexCan(finance, "ceo-approve"), false);
  assert.equal(annexCan(financeViewer, "ceo-approve"), false);
  assert.equal(annexCan(staff, "ceo-approve"), false);
  assert.equal(annexCan(bot, "ceo-approve"), false, "bot (phạm vi all) không duyệt");
  assert.equal(annexCan(ceo, "ceo-approve"), true);
  for (const action of ["create", "edit", "submit", "signed-file", "issue-project"] as const) {
    assert.equal(annexCan(finance, action), true, action);
    assert.equal(annexCan(ceo, action), true, action);
    assert.equal(annexCan(financeViewer, action), false, `chỉ xem: ${action}`);
    assert.equal(annexCan(staff, action), false, action);
    assert.equal(annexCan(bot, action), false, `bot: ${action}`);
  }
});

test("Xem phụ lục: Finance (xem / quản lý), CEO / Quản trị; nhân viên thường không", () => {
  assert.equal(annexCan(finance, "view"), true);
  assert.equal(annexCan(financeViewer, "view"), true);
  assert.equal(annexCan(ceo, "view"), true);
  assert.equal(annexCan(staff, "view"), false);
  assert.deepEqual(annexAbilities(financeViewer), { create: false, edit: false, submit: false, "ceo-approve": false, "signed-file": false, "issue-project": false });
});

test("Máy trạng thái (spec mục 5): sai trạng thái → câu sai trạng thái (API 422)", () => {
  assert.deepEqual(ANNEX_STEPS["ceo-approve"], { from: "SUBMITTED", to: "CEO_APPROVED" });
  assert.equal(annexStepProblem("DRAFT", "ceo-approve"), annexWrongStatusMessage("DRAFT"), "duyệt khi chưa trình");
  assert.equal(annexStepProblem("SUBMITTED", "ceo-approve"), null);
  assert.equal(annexStepProblem("SUBMITTED", "signed-file"), annexWrongStatusMessage("SUBMITTED"));
  assert.equal(annexStepProblem("CEO_APPROVED", "signed-file"), null);
  assert.match(annexWrongStatusMessage("SUBMITTED"), /Chờ CEO duyệt/);
});

test("Trình CEO cần số, khách, nhãn, file bản cuối", () => {
  const base = { status: "DRAFT" as const, number: "PL-01", clientId: "c1", brandId: "b1", finalFileUrl: "https://drive.example.test/pl.pdf" };
  assert.equal(submitProblem(base), null);
  assert.equal(submitProblem({ ...base, finalFileUrl: null }), ANNEX_MSG.finalFileRequired);
  assert.equal(submitProblem({ ...base, number: " " }), ANNEX_MSG.numberRequired);
  assert.equal(submitProblem({ ...base, brandId: null }), ANNEX_MSG.brandRequired);
  assert.equal(submitProblem({ ...base, status: "SUBMITTED" }), annexWrongStatusMessage("SUBMITTED"));
});

test("AC2: phụ lục chưa có file ký → không cấp (422 'Cần file hai bên ký'); AC3: đã có PRJ → trả lại đúng PRJ đó", () => {
  for (const status of ["DRAFT", "SUBMITTED", "CEO_APPROVED"] as const) {
    assert.deepEqual(annexIssueDecision({ status, signedFileUrl: null, projectId: null }), { kind: "error", message: ANNEX_MSG.signedFileRequired, status: 422 });
  }
  assert.deepEqual(annexIssueDecision({ status: "SIGNED", signedFileUrl: "https://x.test/k.pdf", projectId: null }), { kind: "issue" });
  assert.deepEqual(annexIssueDecision({ status: "PROJECT_ISSUED", signedFileUrl: "https://x.test/k.pdf", projectId: "p1" }), { kind: "existing", projectId: "p1" });
  // Dự án đã cấp bị xoá (project_id về trống) → không cấp lại.
  assert.deepEqual(annexIssueDecision({ status: "PROJECT_ISSUED", signedFileUrl: "https://x.test/k.pdf", projectId: null }), {
    kind: "error",
    message: annexWrongStatusMessage("PROJECT_ISSUED"),
    status: 422,
  });
});

test("AC4: hợp đồng không có phụ lục — chưa có file ký → 422; có file + Nhãn → cấp; đã cấp / đã gắn dự án cũ → trả dự án đó; Phụ lục cũ → 422", () => {
  const c = { kind: "CONTRACT", projectId: null, issuedProjectId: null, signedFileUrl: null };
  assert.deepEqual(contractIssueDecision(c, "b1"), { kind: "error", message: ANNEX_MSG.signedFileRequired, status: 422 });
  const signed = { ...c, signedFileUrl: "https://x.test/hd.pdf" };
  assert.deepEqual(contractIssueDecision(signed, null), { kind: "error", message: ANNEX_MSG.contractBrandRequired, status: 422 });
  assert.deepEqual(contractIssueDecision(signed, "b1"), { kind: "issue" });
  assert.deepEqual(contractIssueDecision({ ...signed, issuedProjectId: "p9", projectId: "p9" }, "b1"), { kind: "existing", projectId: "p9" });
  assert.deepEqual(contractIssueDecision({ ...c, projectId: "old" }, null), { kind: "existing", projectId: "old" }, "đã gắn dự án theo cách cũ → coi như đã cấp");
  assert.deepEqual(contractIssueDecision({ ...signed, kind: "ANNEX" }, "b1"), { kind: "error", message: ANNEX_MSG.oldAnnexContract, status: 422 });
});

test("Hợp đồng đã cấp PRJ: form sửa không đổi dự án / loại được", () => {
  assert.equal(contractEditProblem(null, { kind: "CONTRACT", projectId: null }), null);
  assert.equal(contractEditProblem("p1", { kind: "CONTRACT", projectId: "p1" }), null);
  assert.equal(contractEditProblem("p1", { kind: "CONTRACT", projectId: "p2" }), ANNEX_MSG.contractIssuedLocked);
  assert.equal(contractEditProblem("p1", { kind: "CONTRACT", projectId: null }), ANNEX_MSG.contractIssuedLocked);
  assert.equal(contractEditProblem("p1", { kind: "ANNEX", projectId: "p1" }), ANNEX_MSG.contractIssuedLocked);
});

test("AC5: Status HĐ khi cấp = Đang thực hiện (1 trong 8 giá trị của hợp đồng); tên PRJ gọn ≤ 160 ký tự", () => {
  assert.equal(ISSUED_CONTRACT_STATUS, "Đang thực hiện");
  assert.ok((CONTRACT_STATUSES as readonly string[]).includes(ISSUED_CONTRACT_STATUS));
  assert.equal(issuedProjectName("Cty  A", "Nhãn B", { annexNumber: "PL-01" }), "Cty A · Nhãn B — Phụ lục PL-01");
  assert.equal(issuedProjectName("Cty A", "Nhãn B", { contractTitle: "HĐ dịch vụ 2027" }), "Cty A · Nhãn B — HĐ dịch vụ 2027");
  const long = issuedProjectName("K".repeat(150), "N", { annexNumber: "X" });
  assert.equal(long.length, PROJECT_NAME_MAX);
  assert.ok(long.endsWith("…"));
});

test("AC5: việc trước ký gắn vào PRJ = đúng Khách + Nhãn, chưa thuộc dự án, không phải Deal / Epic, cùng nơi lưu với PRJ", () => {
  assert.deepEqual(preSignTaskWhere({ spaceId: "s1", customerId: "c1", brandId: "b1" }), {
    spaceId: "s1",
    brandId: "b1",
    parentId: null,
    dealCode: null,
    crmCustomerLinks: { some: { customerId: "c1" } },
    OR: [{ typeId: null }, { workItemType: { name: { not: "Epic" } } }],
  });
});

test("Thân yêu cầu nháp: số bắt buộc, nhãn bắt buộc trừ khi có việc nguồn, trường lạ → lỗi, file kho phải đúng phụ lục", () => {
  const ctx = { r2Base: "https://files.example.test", filePrefix: "annexes/a1-" };
  assert.deepEqual(parseAnnexDraftBody({ number: "  PL  01 ", brand_id: "b1" }, ctx, { partial: false }), { value: { number: "PL 01", brandId: "b1" } });
  assert.deepEqual(parseAnnexDraftBody({ number: "PL-1", source_task_id: "t1" }, ctx, { partial: false }), { value: { number: "PL-1", sourceTaskId: "t1" } });
  assert.deepEqual(parseAnnexDraftBody({ number: "PL-1" }, ctx, { partial: false }), { error: ANNEX_MSG.brandRequired });
  assert.deepEqual(parseAnnexDraftBody({ brand_id: "b1" }, ctx, { partial: false }), { error: ANNEX_MSG.numberRequired });
  assert.deepEqual(parseAnnexDraftBody({ number: "x".repeat(61), brand_id: "b1" }, ctx, { partial: false }), { error: ANNEX_MSG.numberTooLong });
  assert.deepEqual(parseAnnexDraftBody({ number: "PL", brand_id: "b1", project_id: "p" }, ctx, { partial: false }), { error: "Trường không hỗ trợ: project_id" });
  assert.deepEqual(parseAnnexDraftBody({ final_file_url: "https://files.example.test/annexes/a1-17-pl.pdf" }, ctx, { partial: true }), {
    value: { finalFileUrl: "https://files.example.test/annexes/a1-17-pl.pdf" },
  });
  assert.deepEqual(parseAnnexDraftBody({ final_file_url: "https://files.example.test/annexes/a2-17-pl.pdf" }, ctx, { partial: true }), { error: ANNEX_MSG.fileInvalid });
  assert.deepEqual(parseAnnexDraftBody({ final_file_url: "javascript:alert(1)" }, ctx, { partial: true }), { error: ANNEX_MSG.fileInvalid });
  assert.deepEqual(parseAnnexDraftBody({ final_file_url: "" }, ctx, { partial: true }), { value: { finalFileUrl: null } });
});

test("File ký: thiếu → 'Cần file hai bên ký'; link ngoài nhận; Cấp PRJ hợp đồng nhận brand_id", () => {
  const ctx = { r2Base: "https://files.example.test", prefix: "contracts-signed/c1-" };
  assert.deepEqual(parseSignedFileBody({}, ctx), { error: ANNEX_MSG.signedFileRequired });
  assert.deepEqual(parseSignedFileBody({ signed_file_url: "https://drive.example.test/hd.pdf" }, ctx), { value: { signedFileUrl: "https://drive.example.test/hd.pdf" } });
  assert.deepEqual(parseSignedFileBody({ signed_file_url: "https://files.example.test/contracts-signed/c1-99-hd.pdf" }, ctx), {
    value: { signedFileUrl: "https://files.example.test/contracts-signed/c1-99-hd.pdf" },
  });
  assert.equal(cleanSignFileUrl(null, ctx), null);
  assert.deepEqual(parseContractIssueBody({ brand_id: "b1" }), { value: { brandId: "b1" } });
  assert.deepEqual(parseContractIssueBody({}), { value: { brandId: null } });
  assert.deepEqual(parseContractIssueBody({ brand: "b1" }), { error: "Trường không hỗ trợ: brand" });
});

test("DTO phụ lục: snake_case, nhãn trạng thái, link PRJ", () => {
  const at = new Date("2026-12-19T03:00:00Z");
  const row: AnnexRowSource = {
    id: "a1",
    number: "PL-01",
    status: "PROJECT_ISSUED",
    clientId: "c1",
    brandId: "b1",
    quoteId: null,
    sourceTaskId: null,
    finalFileUrl: "https://x.test/f.pdf",
    ceoApprovedAt: at,
    signedFileUrl: "https://x.test/k.pdf",
    signedAt: at,
    projectId: "p1",
    createdAt: at,
    updatedAt: at,
    client: { id: "c1", name: "Cty A", code: "CUS001" },
    brand: { id: "b1", name: "Nhãn B" },
    quote: null,
    sourceTask: null,
    ceoApprovedBy: { id: "u9", name: "CEO" },
    createdBy: null,
    project: { id: "p1", spaceId: "s1", name: "Cty A · Nhãn B — Phụ lục PL-01", projectCode: "PRJ007", contractStatus: "Đang thực hiện" },
  };
  const dto = annexDto(row);
  assert.equal(dto.status_label, "Đã cấp PRJ");
  assert.equal(dto.editable, false);
  assert.deepEqual(dto.project, { id: "p1", code: "PRJ007", name: "Cty A · Nhãn B — Phụ lục PL-01", contract_status: "Đang thực hiện", href: "/spaces/s1/projects/p1" });
  assert.equal(dto.signed_at, at.toISOString());
});

test("AC1: việc Clients có Khách + Nhãn, không chọn PRJ → form không chặn", () => {
  assert.equal(targetDraftProblem({ area: "CLIENTS", spaceId: "s1", customerId: "c1", brandId: "b1", projectId: "", serviceId: "" }), null);
});

test("POST /api/v1/projects: giữ cách tạo cũ (snake_case → createProject), không nhận annex_id / contract_id", () => {
  assert.deepEqual(projectCreateInputOf({ space_id: "s1", name: "Dự án nội bộ", is_internal: true }), { input: { spaceId: "s1", name: "Dự án nội bộ", isInternal: true } });
  assert.deepEqual(projectCreateInputOf({ space_id: "s1", annex_id: "a1" }), { error: ANNEX_MSG.projectLinkNotAllowed });
  assert.deepEqual(projectCreateInputOf({ space_id: "s1", contract_id: "c1" }), { error: ANNEX_MSG.projectLinkNotAllowed });
  assert.deepEqual(projectCreateInputOf({ foo: 1 }), { error: "Trường không hỗ trợ: foo" });
});
