import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ANNEX_MSG,
  ANNEX_STATUSES,
  ISSUED_CONTRACT_STATUS,
  LEGACY_ANNEX_STATUS_MAP,
  PROJECT_NAME_MAX,
  annexAbilities,
  annexActorOf,
  annexCan,
  annexDto,
  annexIssueDecision,
  annexStatusChangeProblem,
  annexStatusOf,
  annexStoredStatuses,
  annexTrackChanges,
  annexTrackValuesOf,
  canIssueLegacyAnnex,
  cleanSignFileUrl,
  contractEditProblem,
  contractIssueDecision,
  issuedProjectName,
  parseAnnexTrackBody,
  parseSignedFileBody,
  preSignTaskWhere,
  type AnnexRowSource,
} from "./annex-model";
import { CONTRACT_STATUSES } from "@/lib/finance/finance-catalog";
import { projectCreateInputOf } from "@/lib/projects/project-api-model";
import { targetDraftProblem } from "@/lib/tasks/task-area-model";

// OGS-177 / OGS-368 — luật thuần của Phụ lục (6 trạng thái, theo dõi trong Project) + Cấp PRJ cũ. Phần khoá DB chạy ở annex-store.db.test.ts.

const actor = (o: Partial<Parameters<typeof annexActorOf>[0]> = {}) =>
  annexActorOf({ userId: "u1", ceoScope: false, isBot: false, financeView: false, financeManage: false, ...o });
const finance = actor({ financeManage: true });
const financeViewer = actor({ financeView: true });
const ceo = actor({ ceoScope: true });
const staff = actor();
const bot = actor({ isBot: true, ceoScope: true, financeManage: true });

test("OGS-368 mục 8: duyệt phụ lục chỉ CEO; Cấp PRJ / sửa phụ lục chưa gắn PRJ = CEO + Finance; bot chỉ xem", () => {
  assert.equal(annexCan(finance, "ceo-approve"), false);
  assert.equal(annexCan(financeViewer, "ceo-approve"), false);
  assert.equal(annexCan(staff, "ceo-approve"), false);
  assert.equal(annexCan(bot, "ceo-approve"), false, "bot (phạm vi all) không duyệt");
  assert.equal(annexCan(ceo, "ceo-approve"), true);
  for (const action of ["edit", "issue-project"] as const) {
    assert.equal(annexCan(finance, action), true, action);
    assert.equal(annexCan(ceo, action), true, action);
    assert.equal(annexCan(financeViewer, action), false, `chỉ xem: ${action}`);
    assert.equal(annexCan(staff, action), false, action);
    assert.equal(annexCan(bot, action), false, `bot: ${action}`);
  }
  assert.equal(annexCan(finance, "view"), true);
  assert.equal(annexCan(financeViewer, "view"), true);
  assert.equal(annexCan(staff, "view"), false);
  assert.deepEqual(annexAbilities(financeViewer), { edit: false, "ceo-approve": false, "issue-project": false });
});

test("AC4: 6 trạng thái; chuyển tự do, trừ «Đã gửi khách» khi CEO chưa duyệt", () => {
  assert.deepEqual([...ANNEX_STATUSES], ["NOT_STARTED", "DRAFTING", "SENT", "WAITING_SIGN", "SIGNED", "NOT_APPLICABLE"]);
  for (const to of ANNEX_STATUSES) {
    assert.equal(annexStatusChangeProblem(to, true), null, `CEO đã duyệt → ${to}`);
    assert.equal(annexStatusChangeProblem(to, false), to === "SENT" ? ANNEX_MSG.sentNeedsCeo : null, `CEO chưa duyệt → ${to}`);
  }
});

test("AC6: trạng thái cũ → mới (Nháp / Chờ CEO / CEO đã duyệt → Đang soạn; Đã ký / Đã cấp PRJ → Đã ký)", () => {
  assert.equal(annexStatusOf("DRAFT"), "DRAFTING");
  assert.equal(annexStatusOf("SUBMITTED"), "DRAFTING");
  assert.equal(annexStatusOf("CEO_APPROVED"), "DRAFTING");
  assert.equal(annexStatusOf("PROJECT_ISSUED"), "SIGNED");
  assert.equal(annexStatusOf("SIGNED"), "SIGNED");
  assert.equal(annexStatusOf("WAITING_SIGN"), "WAITING_SIGN");
  assert.deepEqual(annexStoredStatuses("DRAFTING").sort(), ["CEO_APPROVED", "DRAFT", "DRAFTING", "SUBMITTED"]);
  assert.deepEqual(annexStoredStatuses("SIGNED").sort(), ["PROJECT_ISSUED", "SIGNED"]);
  assert.deepEqual(annexStoredStatuses("NOT_STARTED"), ["NOT_STARTED"]);
  for (const now of Object.values(LEGACY_ANNEX_STATUS_MAP)) assert.ok((ANNEX_STATUSES as readonly string[]).includes(now));
});

test("Q3: nút Cấp PRJ cũ chỉ cho phụ lục cũ «Đã ký» có bản ký, chưa có PRJ; đã có PRJ → trả lại PRJ đó", () => {
  const signed = { status: "SIGNED", signedFileUrl: "https://x.test/k.pdf", projectId: null };
  assert.deepEqual(annexIssueDecision(signed), { kind: "issue" });
  assert.equal(canIssueLegacyAnnex(signed), true);
  for (const status of ["NOT_STARTED", "DRAFTING", "SENT", "WAITING_SIGN", "NOT_APPLICABLE", "DRAFT", "CEO_APPROVED"]) {
    assert.deepEqual(annexIssueDecision({ ...signed, status }), { kind: "error", message: ANNEX_MSG.legacyIssueOnly, status: 422 }, status);
  }
  assert.deepEqual(annexIssueDecision({ ...signed, signedFileUrl: null }), { kind: "error", message: ANNEX_MSG.legacyIssueOnly, status: 422 });
  assert.deepEqual(annexIssueDecision({ ...signed, projectId: "p1" }), { kind: "existing", projectId: "p1" });
  assert.equal(canIssueLegacyAnnex({ ...signed, projectId: "p1" }), false);
});

test("Q3: hợp đồng không còn cấp PRJ mới — đã cấp / đã gắn dự án cũ → trả dự án đó; còn lại 422", () => {
  assert.deepEqual(contractIssueDecision({ projectId: null, issuedProjectId: null }), { kind: "error", message: ANNEX_MSG.contractIssueRetired, status: 422 });
  assert.deepEqual(contractIssueDecision({ projectId: "p9", issuedProjectId: "p9" }), { kind: "existing", projectId: "p9" });
  assert.deepEqual(contractIssueDecision({ projectId: "old", issuedProjectId: null }), { kind: "existing", projectId: "old" });
});

test("Hợp đồng đã cấp PRJ: form sửa không đổi dự án / loại được", () => {
  assert.equal(contractEditProblem(null, { kind: "CONTRACT", projectId: null }), null);
  assert.equal(contractEditProblem("p1", { kind: "CONTRACT", projectId: "p1" }), null);
  assert.equal(contractEditProblem("p1", { kind: "CONTRACT", projectId: "p2" }), ANNEX_MSG.contractIssuedLocked);
  assert.equal(contractEditProblem("p1", { kind: "CONTRACT", projectId: null }), ANNEX_MSG.contractIssuedLocked);
  assert.equal(contractEditProblem("p1", { kind: "ANNEX", projectId: "p1" }), ANNEX_MSG.contractIssuedLocked);
});

test("Status HĐ cấp theo phụ lục cũ = Đang thực hiện; tên PRJ gọn ≤ 160 ký tự (theo phụ lục / hợp đồng / báo giá)", () => {
  assert.equal(ISSUED_CONTRACT_STATUS, "Đang thực hiện");
  assert.ok((CONTRACT_STATUSES as readonly string[]).includes(ISSUED_CONTRACT_STATUS));
  assert.equal(issuedProjectName("Cty  A", "Nhãn B", { annexNumber: "PL-01" }), "Cty A · Nhãn B — Phụ lục PL-01");
  assert.equal(issuedProjectName("Cty A", "Nhãn B", { contractTitle: "HĐ dịch vụ 2027" }), "Cty A · Nhãn B — HĐ dịch vụ 2027");
  assert.equal(issuedProjectName("Cty A", "Nhãn B", { quoteVersion: 3 }), "Cty A · Nhãn B — Báo giá v3");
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

test("Nhóm Hợp đồng & Phụ lục: chỉ trường gửi lên; trường lạ / trạng thái / ngày / link sai → lỗi; số trống = chưa có số", () => {
  const ctx = { r2Base: "https://files.example.test", filePrefix: "annexes/a1-" };
  assert.deepEqual(parseAnnexTrackBody({ status: "WAITING_SIGN", number: "  PL  01 " }, ctx), { value: { status: "WAITING_SIGN", number: "PL 01" } });
  assert.deepEqual(parseAnnexTrackBody({ number: "" }, ctx), { value: { number: null } });
  assert.deepEqual(parseAnnexTrackBody({ number: "x".repeat(61) }, ctx), { error: ANNEX_MSG.numberTooLong });
  assert.deepEqual(parseAnnexTrackBody({ status: "SUBMITTED" }, ctx), { error: ANNEX_MSG.statusInvalid }, "không nhận trạng thái cũ");
  assert.deepEqual(parseAnnexTrackBody({ project_id: "p" }, ctx), { error: "Trường không hỗ trợ: project_id" });
  assert.deepEqual(parseAnnexTrackBody({ sent_date: "2026-12-29", follow_up_date: null, signed_date: "" }, ctx), {
    value: { sentDate: "2026-12-29", followUpDate: null, signedDate: null },
  });
  assert.deepEqual(parseAnnexTrackBody({ sent_date: "2026-02-30" }, ctx), { error: ANNEX_MSG.dateInvalid });
  assert.deepEqual(parseAnnexTrackBody({ draft_pic_id: "u1" }, ctx), { value: { draftPicId: "u1" } });
  assert.deepEqual(parseAnnexTrackBody({ draft_pic_id: "" }, ctx), { value: { draftPicId: null } });
  assert.deepEqual(parseAnnexTrackBody({ draft_pic_id: "a b" }, ctx), { error: ANNEX_MSG.picNotFound });
  assert.deepEqual(parseAnnexTrackBody({ draft_url: "https://drive.example.test/pl" }, ctx), { value: { finalFileUrl: "https://drive.example.test/pl" } });
  assert.deepEqual(parseAnnexTrackBody({ signed_url: "https://files.example.test/annexes/a1-17-pl.pdf" }, ctx), {
    value: { signedFileUrl: "https://files.example.test/annexes/a1-17-pl.pdf" },
  });
  assert.deepEqual(parseAnnexTrackBody({ signed_url: "https://files.example.test/annexes/a2-17-pl.pdf" }, ctx), { error: ANNEX_MSG.fileInvalid });
  assert.deepEqual(parseAnnexTrackBody({ draft_url: "javascript:alert(1)" }, ctx), { error: ANNEX_MSG.fileInvalid });
  assert.deepEqual(parseAnnexTrackBody({ draft_url: "" }, ctx), { value: { finalFileUrl: null } });
});

test("AC4: mỗi trường thật sự đổi = 1 dòng lịch sử; gửi lại giá trị cũ → không ghi", () => {
  const before = annexTrackValuesOf({
    status: "CEO_APPROVED",
    number: "PL-01",
    draftPicId: null,
    finalFileUrl: null,
    signedFileUrl: null,
    sentDate: null,
    followUpDate: null,
    signedDate: new Date("2026-12-20T00:00:00Z"),
  });
  assert.equal(before.status, "DRAFTING", "đọc trạng thái cũ theo bảng chuyển");
  assert.equal(before.signedDate, "2026-12-20");
  assert.deepEqual(annexTrackChanges(before, { status: "DRAFTING", number: "PL-01", signedDate: "2026-12-20" }), []);
  assert.deepEqual(annexTrackChanges(before, { status: "WAITING_SIGN", draftPicId: "u2", number: "PL-01" }), [
    { field: "status", oldValue: "DRAFTING", newValue: "WAITING_SIGN" },
    { field: "draftPicId", oldValue: null, newValue: "u2" },
  ]);
  assert.deepEqual(annexTrackChanges(before, { signedDate: null }), [{ field: "signedDate", oldValue: "2026-12-20", newValue: null }]);
});

test("File ký hợp đồng: thiếu → 'Cần file hai bên ký'; link ngoài nhận; file kho phải đúng hợp đồng", () => {
  const ctx = { r2Base: "https://files.example.test", prefix: "contracts-signed/c1-" };
  assert.deepEqual(parseSignedFileBody({}, ctx), { error: ANNEX_MSG.signedFileRequired });
  assert.deepEqual(parseSignedFileBody({ signed_file_url: "https://drive.example.test/hd.pdf" }, ctx), { value: { signedFileUrl: "https://drive.example.test/hd.pdf" } });
  assert.deepEqual(parseSignedFileBody({ signed_file_url: "https://files.example.test/contracts-signed/c1-99-hd.pdf" }, ctx), {
    value: { signedFileUrl: "https://files.example.test/contracts-signed/c1-99-hd.pdf" },
  });
  assert.deepEqual(parseSignedFileBody({ signed_file_url: "https://files.example.test/contracts-signed/c2-99-hd.pdf" }, ctx), { error: ANNEX_MSG.fileInvalid });
  assert.equal(cleanSignFileUrl(null, ctx), null);
});

test("DTO phụ lục: snake_case, trạng thái cũ đổi sang mới, CEO duyệt riêng, link PRJ, nút Cấp PRJ cũ", () => {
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
    sentDate: null,
    followUpDate: null,
    signedDate: new Date("2026-12-19T00:00:00Z"),
    projectId: "p1",
    createdAt: at,
    updatedAt: at,
    client: { id: "c1", name: "Cty A", code: "CUS001" },
    brand: { id: "b1", name: "Nhãn B" },
    quote: null,
    sourceTask: null,
    ceoApprovedBy: { id: "u9", name: "CEO" },
    draftPic: { id: "u2", name: "Finance" },
    createdBy: null,
    project: { id: "p1", spaceId: "s1", name: "Cty A · Nhãn B — Phụ lục PL-01", projectCode: "PRJ007", contractStatus: "Đang thực hiện" },
  };
  const dto = annexDto(row);
  assert.equal(dto.status, "SIGNED");
  assert.equal(dto.status_label, "Đã ký");
  assert.equal(dto.ceo_approved_at, at.toISOString());
  assert.deepEqual(dto.ceo_approved_by, { id: "u9", name: "CEO" });
  assert.deepEqual(dto.draft_pic, { id: "u2", name: "Finance" });
  assert.equal(dto.draft_url, "https://x.test/f.pdf");
  assert.equal(dto.signed_url, "https://x.test/k.pdf");
  assert.equal(dto.signed_date, "2026-12-19");
  assert.equal(dto.legacy_issue, false, "đã có PRJ");
  assert.deepEqual(dto.project, { id: "p1", code: "PRJ007", name: "Cty A · Nhãn B — Phụ lục PL-01", contract_status: "Đang thực hiện", href: "/spaces/s1/projects/p1" });
  assert.equal(annexDto({ ...row, status: "SIGNED", projectId: null, project: null }).legacy_issue, true);
});

test("AC1: việc Clients có Khách + Nhãn, không chọn PRJ → form không chặn", () => {
  assert.equal(targetDraftProblem({ area: "CLIENTS", spaceId: "s1", customerId: "c1", brandId: "b1", projectId: "", serviceId: "" }), null);
});

test("POST /api/v1/projects (không có client_id): giữ cách tạo cũ, không nhận annex_id / contract_id", () => {
  assert.deepEqual(projectCreateInputOf({ space_id: "s1", name: "Dự án nội bộ", is_internal: true }), { input: { spaceId: "s1", name: "Dự án nội bộ", isInternal: true } });
  assert.deepEqual(projectCreateInputOf({ space_id: "s1", annex_id: "a1" }), { error: ANNEX_MSG.projectLinkNotAllowed });
  assert.deepEqual(projectCreateInputOf({ space_id: "s1", contract_id: "c1" }), { error: ANNEX_MSG.projectLinkNotAllowed });
  assert.deepEqual(projectCreateInputOf({ foo: 1 }), { error: "Trường không hỗ trợ: foo" });
});
