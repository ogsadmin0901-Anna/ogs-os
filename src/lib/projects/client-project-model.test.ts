import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CONTRACT_STATUSES, LEGACY_CONTRACT_STATUSES } from "@/lib/finance/finance-catalog";
import {
  PROJECT_CONTRACT_STATUSES,
  PROJECT_ENDED_STATUS,
  PROJECT_LIFECYCLE_MSG,
  acceptanceSummary,
  annexFileRows,
  cannotCloseMessage,
  childTaskCode,
  closeDecision,
  copiedServices,
  daysRunning,
  effectiveServiceRows,
  endedNoBudgetMessage,
  flattenTaskRows,
  isProjectEnded,
  outstandingOf,
  parseRenewBody,
  projectContractStatusCode,
  renewAnnexProblem,
  renewDecision,
  serviceTaskCounts,
} from "./client-project-model";

// OGS-212 — luật thuần của dự án khách: Status "Đã kết thúc", Đóng, Gia hạn, số liệu Tổng quan, bảng Dịch vụ / Việc / File.

test("Status HĐ dự án: thêm Đã kết thúc (mã ENDED), không đổi danh mục Status của hợp đồng", () => {
  // OGS-240: 8 chữ chọn được + "Tạm dừng" (chữ cũ, dữ liệu cũ còn) + "Đã kết thúc".
  assert.equal(PROJECT_CONTRACT_STATUSES.length, CONTRACT_STATUSES.length + LEGACY_CONTRACT_STATUSES.length + 1);
  assert.ok(PROJECT_CONTRACT_STATUSES.includes(PROJECT_ENDED_STATUS));
  assert.ok(!(CONTRACT_STATUSES as readonly string[]).includes(PROJECT_ENDED_STATUS));
  assert.equal(projectContractStatusCode(PROJECT_ENDED_STATUS), "ENDED");
  assert.equal(projectContractStatusCode("Đang thực hiện"), "IN_PROGRESS");
  assert.equal(projectContractStatusCode("lạ"), null);
  assert.equal(projectContractStatusCode(null), null);
  assert.ok(isProjectEnded("Đã kết thúc"));
  assert.ok(!isProjectEnded("Hoàn thành"));
});

test("Đóng: 5 Status đóng được (OGS-240 thêm Đang nghiệm thu) → close; đã kết thúc → 409; nội bộ / Status khác → 422", () => {
  for (const s of ["Đang thực hiện", "Đang nghiệm thu", "Tạm dừng", "Hoàn thành", "Đã thanh lý"]) {
    assert.deepEqual(closeDecision({ issuedFrom: "annex", contractStatus: s }), { kind: "close" }, s);
  }
  assert.deepEqual(closeDecision({ issuedFrom: "contract", contractStatus: "Đang thực hiện" }), { kind: "close" });
  assert.deepEqual(closeDecision({ issuedFrom: "annex", contractStatus: PROJECT_ENDED_STATUS }), { kind: "error", message: PROJECT_LIFECYCLE_MSG.alreadyEnded, status: 409 });
  assert.deepEqual(closeDecision({ issuedFrom: null, contractStatus: "Đang thực hiện" }), { kind: "error", message: PROJECT_LIFECYCLE_MSG.notClient, status: 422 });
  assert.deepEqual(closeDecision({ issuedFrom: "annex", contractStatus: "Hủy" }), { kind: "error", message: cannotCloseMessage("Hủy"), status: 422 });
  assert.equal(closeDecision({ issuedFrom: "annex", contractStatus: null }).kind, "error");
});

const SIGNED = { status: "SIGNED", signedFileUrl: "https://drive.example/a.pdf", projectId: null, clientId: "c1", brandId: "b1" };
const OLD = { issuedFrom: "annex" as const, successorId: null, customerId: "c1", brandId: "b1" };

test("Gia hạn: phụ lục Đã ký + file ký + chưa cấp + cùng Nhãn → được", () => {
  assert.deepEqual(renewDecision(OLD, SIGNED), { kind: "renew" });
  assert.equal(renewAnnexProblem(OLD, SIGNED), null);
});

test("Gia hạn: thiếu phụ lục / chưa ký / thiếu file ký / đã cấp / khác Nhãn → từ chối (không có PRJ nháp)", () => {
  assert.deepEqual(renewDecision(OLD, null), { kind: "error", message: PROJECT_LIFECYCLE_MSG.annexRequired, status: 422 });
  assert.equal(renewAnnexProblem(OLD, { ...SIGNED, status: "CEO_APPROVED" }), PROJECT_LIFECYCLE_MSG.annexNotSigned);
  assert.equal(renewAnnexProblem(OLD, { ...SIGNED, signedFileUrl: null }), PROJECT_LIFECYCLE_MSG.annexNoSignedFile);
  assert.equal(renewAnnexProblem(OLD, { ...SIGNED, signedFileUrl: "  " }), PROJECT_LIFECYCLE_MSG.annexNoSignedFile);
  assert.equal(renewAnnexProblem(OLD, { ...SIGNED, projectId: "p9" }), PROJECT_LIFECYCLE_MSG.annexIssued);
  assert.equal(renewAnnexProblem(OLD, { ...SIGNED, status: "PROJECT_ISSUED" }), PROJECT_LIFECYCLE_MSG.annexIssued);
  assert.equal(renewAnnexProblem(OLD, { ...SIGNED, brandId: "b2" }), PROJECT_LIFECYCLE_MSG.annexOtherBrand);
  assert.equal(renewAnnexProblem(OLD, { ...SIGNED, clientId: "c2" }), PROJECT_LIFECYCLE_MSG.annexOtherClient);
  assert.equal(renewDecision(OLD, { ...SIGNED, brandId: "b2" }).kind, "error");
});

test("Gia hạn lần 2 cùng PRJ cũ → 409; dự án nội bộ → 422", () => {
  assert.deepEqual(renewDecision({ ...OLD, successorId: "p2" }, SIGNED), { kind: "error", message: PROJECT_LIFECYCLE_MSG.alreadyRenewed, status: 409 });
  assert.deepEqual(renewDecision({ ...OLD, issuedFrom: null }, SIGNED), { kind: "error", message: PROJECT_LIFECYCLE_MSG.notClient, status: 422 });
});

test("Gia hạn PRJ cấp từ hợp đồng (chưa lưu Nhãn): chỉ kiểm cùng Khách, vẫn bắt buộc phụ lục Đã ký", () => {
  const fromContract = { issuedFrom: "contract" as const, successorId: null, customerId: "c1", brandId: null };
  assert.deepEqual(renewDecision(fromContract, { ...SIGNED, brandId: "b7" }), { kind: "renew" });
  assert.equal(renewAnnexProblem(fromContract, { ...SIGNED, clientId: "c2" }), PROJECT_LIFECYCLE_MSG.annexOtherClient);
  assert.equal(renewDecision(fromContract, null).kind, "error");
});

test("parseRenewBody: đủ trường, bắt buộc phụ lục, ngày đúng dạng + thứ tự, dịch vụ không trùng", () => {
  assert.deepEqual(
    parseRenewBody({ annex_id: "a1", start_date: "2027-01-01", end_date: "2027-12-31", services: [{ service_id: "s1", pic_user_id: "u1" }, { service_id: "s2" }] }),
    { value: { annexId: "a1", startDate: "2027-01-01", endDate: "2027-12-31", services: [{ serviceId: "s1", picUserId: "u1" }, { serviceId: "s2", picUserId: null }] } },
  );
  assert.deepEqual(parseRenewBody({ annex_id: "a1" }), { value: { annexId: "a1", startDate: null, endDate: null, services: [] } });
  assert.deepEqual(parseRenewBody({}), { error: PROJECT_LIFECYCLE_MSG.annexRequired });
  assert.deepEqual(parseRenewBody({ annex_id: "" }), { error: PROJECT_LIFECYCLE_MSG.annexRequired });
  assert.deepEqual(parseRenewBody({ annex_id: "a1", start_date: "2027-02-30" }), { error: PROJECT_LIFECYCLE_MSG.dateInvalid });
  assert.deepEqual(parseRenewBody({ annex_id: "a1", start_date: "2027-03-01", end_date: "2027-02-01" }), { error: PROJECT_LIFECYCLE_MSG.periodOrder });
  assert.deepEqual(parseRenewBody({ annex_id: "a1", services: [{ service_id: "s1" }, { service_id: "s1" }] }), { error: PROJECT_LIFECYCLE_MSG.serviceDuplicate });
  assert.deepEqual(parseRenewBody({ annex_id: "a1", services: [{ service_id: "" }] }), { error: PROJECT_LIFECYCLE_MSG.serviceRequired });
  assert.deepEqual(parseRenewBody({ annex_id: "a1", services: [{ service_id: "s1", value: 5 }] }), { error: PROJECT_LIFECYCLE_MSG.bodyInvalid });
  assert.deepEqual(parseRenewBody({ annex_id: "a1", extra: 1 }), { error: PROJECT_LIFECYCLE_MSG.bodyInvalid });
  assert.deepEqual(parseRenewBody({ annex_id: "a1", services: Array.from({ length: 31 }, (_, i) => ({ service_id: `s${i}` })) }), { error: PROJECT_LIFECYCLE_MSG.servicesTooMany });
});

test("Chép dịch vụ khi gia hạn: chỉ Dịch vụ + PIC, bỏ trùng, không có Giá trị", () => {
  const out = copiedServices([
    { serviceId: "s1", picUserId: "u1", value: 100 } as { serviceId: string; picUserId: string | null },
    { serviceId: "s1", picUserId: "u2" },
    { serviceId: "s2", picUserId: null },
  ]);
  assert.deepEqual(out, [{ serviceId: "s1", picUserId: "u1" }, { serviceId: "s2", picUserId: null }]);
  assert.ok(out.every((s) => !("value" in s)));
});

test("Dịch vụ của dự án: chưa có dòng → 1 dòng theo dịch vụ đang gắn, PIC = PIC dự án, Giá trị trống", () => {
  const pic = { id: "u1" };
  assert.deepEqual(effectiveServiceRows([], { serviceId: "s1", serviceName: "Ads", pic }), [{ id: null, serviceId: "s1", serviceName: "Ads", pic, value: null }]);
  assert.deepEqual(effectiveServiceRows([], null), []);
  const saved = [{ id: "r1", serviceId: "s2", serviceName: "SEO", pic: null, value: 5 }];
  assert.deepEqual(effectiveServiceRows(saved, { serviceId: "s1", serviceName: "Ads", pic }), saved);
});

test("Còn phải thu = Giá trị HĐ − Đã thu, không âm", () => {
  assert.equal(outstandingOf(100, 30), 70);
  assert.equal(outstandingOf(100, 130), 0);
  assert.equal(outstandingOf(0, 0), 0);
});

test("Số ngày chạy: tính cả ngày bắt đầu, chưa tới ngày → 0, không có ngày → null", () => {
  assert.equal(daysRunning("2026-12-23", "2026-12-23"), 1);
  assert.equal(daysRunning("2026-12-01", "2026-12-23"), 23);
  assert.equal(daysRunning("2026-02-28", "2026-03-01"), 2);
  assert.equal(daysRunning("2027-01-01", "2026-12-23"), 0);
  assert.equal(daysRunning(null, "2026-12-23"), null);
});

test("Biên bản nghiệm thu: Đã ký theo tháng nghiệm thu, Chờ ký theo tháng bàn giao, bỏ trùng, theo thời gian", () => {
  assert.deepEqual(
    acceptanceSummary([
      { deliveryDate: "2026-11-30", acceptanceDate: null, acceptanceDocUrl: null },
      { deliveryDate: "2026-10-31", acceptanceDate: "2026-10-28", acceptanceDocUrl: "https://x/bbnt.pdf" },
      { deliveryDate: "2026-11-15", acceptanceDate: null, acceptanceDocUrl: "  " },
      { deliveryDate: null, acceptanceDate: null, acceptanceDocUrl: null },
    ]),
    [
      { state: "signed", year: 2026, month: 10 },
      { state: "pending", year: 2026, month: 11 },
    ],
  );
  assert.deepEqual(acceptanceSummary([]), []);
});

test("Việc mở / quá hạn theo dịch vụ: chỉ việc còn mở có dịch vụ", () => {
  const m = serviceTaskCounts([
    { serviceId: "s1", open: true, overdue: true },
    { serviceId: "s1", open: true, overdue: false },
    { serviceId: "s1", open: false, overdue: false },
    { serviceId: null, open: true, overdue: true },
    { serviceId: "s2", open: true, overdue: false },
  ]);
  assert.deepEqual(m.get("s1"), { open: 2, overdue: 1 });
  assert.deepEqual(m.get("s2"), { open: 1, overdue: 0 });
  assert.equal(m.get("s3"), undefined);
});

test("Bảng Việc: việc con ngay dưới việc cha, mã con OGS-201.1, mở việc cha, PIC trống → theo việc cha", () => {
  assert.equal(childTaskCode("OGS-201", 0), "OGS-201.1");
  const rows = flattenTaskRows([
    {
      id: "t1",
      code: "OGS-201",
      title: "Việc A",
      status: "IN_PROGRESS",
      serviceName: "Ads",
      pic: "An",
      spaceId: "sp",
      subtasks: [
        { id: "s1", title: "Con 1", status: "TODO", pic: null },
        { id: "s2", title: "Con 2", status: "DONE", pic: "Bình" },
      ],
    },
    { id: "t2", code: "OGS-202", title: "Việc B", status: "TODO", serviceName: null, pic: null, spaceId: "sp", subtasks: [] },
  ]);
  assert.deepEqual(rows.map((r) => [r.code, r.child, r.openTaskId, r.pic, r.serviceName]), [
    ["OGS-201", false, "t1", "An", "Ads"],
    ["OGS-201.1", true, "t1", "An", "Ads"],
    ["OGS-201.2", true, "t1", "Bình", "Ads"],
    ["OGS-202", false, "t2", null, null],
  ]);
});

test("Bảng File · Loại · Ngày: báo giá đã duyệt, bằng chứng khách xác nhận, phụ lục hai bên ký, hợp đồng; bỏ dòng không có link", () => {
  const rows = annexFileRows({
    annex: {
      number: "PL-01",
      signedFileUrl: "https://x/pl.pdf",
      signedDate: "2026-12-20",
      quote: { version: 2, fileUrl: "https://x/q.pdf", approvedDate: "2026-12-01", confirmation: { evidenceUrl: null, confirmedDate: "2026-12-05" } },
    },
    contracts: [
      { id: "c1", code: "CON001", title: "HĐ khung", fileUrl: "https://x/c.pdf", date: "2026-01-02" },
      { id: "c2", code: "CON002", title: "HĐ khác", fileUrl: null, date: null },
    ],
  });
  assert.deepEqual(rows.map((r) => [r.kind, r.name, r.date]), [
    ["approvedQuote", "v2", "2026-12-01"],
    ["signedAnnex", "PL-01", "2026-12-20"],
    ["contract", "CON001 · HĐ khung", "2026-01-02"],
  ]);
  assert.deepEqual(annexFileRows({ annex: null, contracts: [] }), []);
});

test("Câu báo ngân sách cho PRJ Đã kết thúc", () => {
  assert.equal(endedNoBudgetMessage("PRJ007"), "Dự án PRJ007 đã kết thúc — không thêm ngân sách tháng mới");
});

test("OGS-240: CHECK Status HĐ của dự án trong file SQL mới = đúng PROJECT_CONTRACT_STATUSES (có Đang nghiệm thu, Tạm dừng, Đã kết thúc)", () => {
  const sql = readFileSync(join(process.cwd(), "prisma/sql/2026-12-24-ogs240-contract-status-accepting.sql"), "utf8");
  const list = /"contract_status" IN \(([^)]*)\)/.exec(sql)?.[1] ?? "";
  const values = [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual([...values].sort(), [...PROJECT_CONTRACT_STATUSES].sort());
  assert.ok(values.includes("Đang nghiệm thu"));
  assert.doesNotMatch(sql, /^\s*(BEGIN|COMMIT)\b/im, "phát hành tự bọc transaction — file không tự BEGIN / COMMIT");
  assert.equal(projectContractStatusCode("Đang nghiệm thu"), "ACCEPTING");
  assert.equal(projectContractStatusCode("Tạm dừng"), "PAUSED", "chữ cũ vẫn có tên hiển thị");
});

test("OGS-240 (Anna sửa 24/12): SQL chạy tay Tạm dừng → Hủy cho hợp đồng + dự án, có audit_log và file quay lui", () => {
  const dir = join(process.cwd(), "prisma/sql/manual");
  const up = readFileSync(join(dir, "2026-12-24-ogs240-tam-dung-sang-huy.sql"), "utf8");
  const down = readFileSync(join(dir, "2026-12-24-ogs240-tam-dung-sang-huy-rollback.sql"), "utf8");
  assert.ok((CONTRACT_STATUSES as readonly string[]).includes("Hủy"), "Hủy là chữ DB của Hủy HĐ");
  for (const [table, col] of [["fin_contract", "status"], ["space_project", "contract_status"]]) {
    assert.match(up, new RegExp(`UPDATE "${table}" SET "${col}" = 'Hủy', "updatedAt" = now\\(\\) WHERE "${col}" = 'Tạm dừng'`), table);
    assert.match(down, new RegExp(`UPDATE "${table}" \\w+ SET "${col}" = 'Tạm dừng'`), `${table} quay lui`);
  }
  assert.match(up, /'source', 'OGS-240-tam-dung'/);
  assert.match(down, /last\.source = 'OGS-240-tam-dung'/);
  assert.ok(PROJECT_CONTRACT_STATUSES.includes("Tạm dừng"), "CHECK vẫn nhận Tạm dừng → quay lui được");
});
