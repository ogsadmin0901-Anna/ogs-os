// node:test — chạy: npx tsx --test src/lib/crm/deal-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEAL_PIPELINE_STAGES,
  canonicalDealStage,
  dealAgeDays,
  findSameNameProject,
  formatDealCode,
  handoverOverwrites,
  handoverProjectPatch,
  isValidQuoteUrl,
  isWonTransition,
  lossReasonError,
  LOSS_REASON_REQUIRED,
  measureRangeError,
  normalizeProjectName,
  sortDealStages,
  stagePhaseError,
  statusOfPhase,
  wonProjectOwnerId,
  handoverProjectName,
} from "@/lib/crm/deal-model";
import { dealOutcome } from "@/lib/crm/deal-outcome";

test("bảng ánh xạ cố định: 7 stage → Open / Won / Lost (AC1)", () => {
  const map = Object.fromEntries(DEAL_PIPELINE_STAGES.map((s) => [s.name, s.status]));
  assert.deepEqual(map, {
    Pitching: "OPEN",
    "Dealing contract": "OPEN",
    Pending: "OPEN",
    "Sign off": "WON",
    Active: "WON",
    "Inactive/ Closed": "WON",
    Cancel: "LOST",
  });
  // Phase lưu ở stage cùng nhóm với Status.
  for (const s of DEAL_PIPELINE_STAGES) assert.equal(statusOfPhase(s.phase), s.status, s.name);
});

test("Deal Status theo TÊN stage cố định thắng phase lưu sai; stage tự thêm theo phase", () => {
  assert.equal(dealOutcome("TODO", "Sign off", "LEAD"), "WON");
  assert.equal(dealOutcome("DONE", "Pending", "WON"), "OPEN");
  assert.equal(dealOutcome("TODO", "cancel", null), "LOST");
  assert.equal(dealOutcome("TODO", "Inactive/Closed", "LEAD"), "WON");
  assert.equal(dealOutcome("TODO", "Stage riêng", "WON"), "WON");
  assert.equal(dealOutcome("TODO", "Stage riêng", "QUALIFIED"), "OPEN");
});

test("tên stage so không phân biệt hoa thường / khoảng trắng quanh dấu /", () => {
  assert.equal(canonicalDealStage("  inactive /closed ")?.name, "Inactive/ Closed");
  assert.equal(canonicalDealStage("Dealing   Contract")?.name, "Dealing contract");
  assert.equal(canonicalDealStage("Won"), null);
  assert.equal(canonicalDealStage(null), null);
});

test("phase của stage cố định phải cùng nhóm", () => {
  assert.equal(stagePhaseError("Cancel", "LOST"), null);
  assert.match(stagePhaseError("Cancel", "WON") ?? "", /Lost/);
  assert.equal(stagePhaseError("Pending", "QUALIFIED"), null);
  assert.equal(stagePhaseError("Pending", "LEAD"), null);
  assert.match(stagePhaseError("Active", "LEAD") ?? "", /Won/);
  assert.equal(stagePhaseError("Stage riêng", "LOST"), null);
});

test("mã DEAL: tối thiểu 3 chữ số, quá 999 thì 4 chữ số", () => {
  assert.equal(formatDealCode(1), "DEAL001");
  assert.equal(formatDealCode(42), "DEAL042");
  assert.equal(formatDealCode(999), "DEAL999");
  assert.equal(formatDealCode(1000), "DEAL1000");
});

test("Lost bắt buộc lý do (AC2)", () => {
  assert.equal(lossReasonError("LOST", ""), LOSS_REASON_REQUIRED);
  assert.equal(lossReasonError("LOST", "   "), LOSS_REASON_REQUIRED);
  assert.equal(lossReasonError("LOST", null), LOSS_REASON_REQUIRED);
  assert.equal(lossReasonError("LOST", "Khách chọn bên khác"), null);
  assert.equal(lossReasonError("OPEN", ""), null);
  assert.equal(lossReasonError("WON", null), null);
});

test("kỳ đo: Đến ≥ Từ", () => {
  assert.equal(measureRangeError("2027-01-01", "2027-01-01"), null);
  assert.equal(measureRangeError("2027-01-01", "2027-03-31"), null);
  assert.ok(measureRangeError("2027-03-01", "2027-02-28"));
  assert.equal(measureRangeError(null, "2027-02-28"), null);
  assert.ok(measureRangeError(new Date("2027-03-01T00:00:00Z"), new Date("2027-02-01T00:00:00Z")));
});

test("link báo giá chỉ nhận http / https", () => {
  assert.equal(isValidQuoteUrl("https://docs.google.com/x"), true);
  assert.equal(isValidQuoteUrl("http://a.vn"), true);
  assert.equal(isValidQuoteUrl("javascript:alert(1)"), false);
  assert.equal(isValidQuoteUrl("docs.google.com"), false);
});

test("tuổi deal: deal mở đếm tới hôm nay, Won / Lost dừng ở ngày vào nhóm (giờ VN)", () => {
  const now = new Date("2026-12-09T03:00:00Z");
  // Tạo 23:30 ngày 30/11 giờ VN (16:30 UTC) → 9 ngày tới 09/12.
  assert.equal(dealAgeDays({ createdAt: "2026-11-30T16:30:00Z", status: "OPEN" }, now), 9);
  assert.equal(dealAgeDays({ createdAt: "2026-11-30T16:30:00Z", status: "WON", wonAt: "2026-12-03T02:00:00Z" }, now), 3);
  assert.equal(dealAgeDays({ createdAt: "2026-12-01T02:00:00Z", status: "LOST", lostAt: null, stageChangedAt: "2026-12-05T02:00:00Z" }, now), 4);
  assert.equal(dealAgeDays({ createdAt: "2026-12-09T01:00:00Z", status: "OPEN" }, now), 0);
});

test("trùng tên dự án: bỏ khoảng trắng thừa, không phân biệt hoa thường (AC5)", () => {
  assert.equal(normalizeProjectName("  Triển   khai  ABC "), "triển khai abc");
  const projects = [{ id: "p1", name: "Triển khai ABC" }, { id: "p2", name: "Khác" }];
  assert.equal(findSameNameProject("triển KHAI   abc", projects)?.id, "p1");
  assert.equal(findSameNameProject("Triển khai ABD", projects), null);
  assert.equal(findSameNameProject("   ", projects), null);
});

test("chép sang dự án: chỉ trường deal có giá trị; ngân sách kèm tiền tệ", () => {
  assert.deepEqual(handoverProjectPatch({ nmvTarget: null, approvedBudget: null, currency: "VND", measureFrom: null, measureTo: null }), {});
  assert.deepEqual(handoverProjectPatch({ nmvTarget: 5e9, approvedBudget: 2e8, currency: "USD", measureFrom: "2027-01-01", measureTo: "2027-06-30" }), {
    nmvTarget: 5e9,
    approvedBudget: 2e8,
    budgetCurrency: "USD",
    measureFrom: "2027-01-01",
    measureTo: "2027-06-30",
  });
  assert.deepEqual(handoverProjectPatch({ nmvTarget: 0, approvedBudget: 1, currency: null, measureFrom: null, measureTo: null }), {
    nmvTarget: 0,
    approvedBudget: 1,
    budgetCurrency: "VND",
  });
});

test("báo trước trường dự án bị ghi đè", () => {
  const deal = { nmvTarget: 1, approvedBudget: null, currency: "VND", measureFrom: "2027-01-01", measureTo: null };
  assert.deepEqual(handoverOverwrites({ nmvTarget: 9, approvedBudget: 9, measureFrom: "2026-01-01", measureTo: null }, deal), ["NMV target", "Kỳ đo"]);
  assert.deepEqual(handoverOverwrites({ nmvTarget: null, approvedBudget: null, measureFrom: null, measureTo: null }, deal), []);
});

test("OGS-84: kanban deal 7 cột theo đặc tả 10.3, Pending → Open, Cancel → Lost", () => {
  assert.deepEqual(
    DEAL_PIPELINE_STAGES.map((s) => s.name),
    ["Pitching", "Dealing contract", "Sign off", "Active", "Inactive/ Closed", "Pending", "Cancel"],
  );
  assert.equal(dealOutcome("TODO", "Pending", "QUALIFIED"), "OPEN");
  assert.equal(dealOutcome("TODO", "Cancel", "LOST"), "LOST");
  // Thứ tự cũ trong DB (Pending đứng thứ 3) + stage tự thêm → sắp lại, stage tự thêm ra sau, không đổi mảng gốc.
  const db = ["Pitching", "Dealing contract", "Pending", "Stage riêng", "Sign off", "Active", "inactive /closed", "Cancel"].map((name) => ({ name }));
  assert.deepEqual(
    sortDealStages(db).map((s) => s.name),
    ["Pitching", "Dealing contract", "Sign off", "Active", "inactive /closed", "Pending", "Cancel", "Stage riêng"],
  );
  assert.equal(db[2].name, "Pending");
});

test("OGS-142: deal vào nhóm Thắng lần đầu mới tự tạo dự án", () => {
  assert.equal(isWonTransition("OPEN", "WON"), true);
  assert.equal(isWonTransition("LOST", "WON"), true);
  // Đổi giữa các stage Thắng (Sign off → Active) hoặc deal đã Thắng từ trước: không tạo (không tạo bù).
  assert.equal(isWonTransition("WON", "WON"), false);
  assert.equal(isWonTransition("OPEN", "LOST"), false);
  assert.equal(isWonTransition("WON", "OPEN"), false);
});

test("OGS-142: PIC dự án tự tạo — người chọn → người phụ trách khách (còn là thành viên) → trống", () => {
  assert.equal(wonProjectOwnerId("u1", "u2", true), "u1");
  assert.equal(wonProjectOwnerId(null, "u2", true), null);
  assert.equal(wonProjectOwnerId(undefined, "u2", true), "u2");
  assert.equal(wonProjectOwnerId(undefined, "u2", false), null);
  assert.equal(wonProjectOwnerId(undefined, null, false), null);
});

test("OGS-131 handoverProjectName: \"[Khách] · [Dịch vụ]\"; thiếu dịch vụ → tên khách; deal chưa có khách → tên deal", () => {
  assert.equal(handoverProjectName("Adiva", "TikTok Shop Operation", "Deal Adiva Q1"), "Adiva · TikTok Shop Operation");
  assert.equal(handoverProjectName(" Adiva ", null, "Deal Adiva Q1"), "Adiva");
  assert.equal(handoverProjectName(null, "TikTok Shop Operation", " Deal Adiva Q1 "), "Deal Adiva Q1");
});
