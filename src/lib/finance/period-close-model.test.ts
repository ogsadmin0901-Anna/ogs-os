import { test } from "node:test";
import assert from "node:assert/strict";
import { finMessages } from "./pnl-i18n";
import { unmatchedOf } from "./finance-dashboard-model";
import {
  checklistHrefs,
  checklistOf,
  countsByMonth,
  lockLogReason,
  normalizeDecisionNote,
  normalizeReopenReason,
  openItemsOf,
  periodRowAbilities,
  periodStateOf,
  reopenDecisionProblem,
  reopenRequestProblem,
  sumChecklists,
  UNMATCHED_TOLERANCE_VND,
  type PeriodCloseViewer,
  type ReopenPending,
} from "./period-close-model";

// OGS-406 — luật checklist trước khóa kỳ + luồng xin / duyệt mở lại kỳ (D3 = B).

const labels = finMessages("vi").checklist;

test("countsByMonth: dòng đếm tổng hợp (số hoặc bigint) → Map tháng, bỏ 0, cộng dồn tháng trùng", () => {
  const m = countsByMonth([
    { month: "2026-12", n: BigInt(2) },
    { month: "2026-11", n: 1 },
    { month: "2026-10", n: 0 },
    { month: "2026-12", n: 1 },
  ]);
  assert.equal(m.get("2026-12"), 3);
  assert.equal(m.get("2026-11"), 1);
  assert.equal(m.has("2026-10"), false);
});

test("UNMATCHED_TOLERANCE_VND: cùng ngưỡng 1₫ với unmatchedOf của Tổng quan", () => {
  assert.equal(UNMATCHED_TOLERANCE_VND, 1);
  assert.equal(unmatchedOf([{ direction: "IN", amount: 1_000_000, matched: 1_000_000 - UNMATCHED_TOLERANCE_VND }]).count, 0);
  assert.equal(unmatchedOf([{ direction: "IN", amount: 1_000_000, matched: 1_000_000 - UNMATCHED_TOLERANCE_VND - 1 }]).count, 1);
});

test("checklistOf / sumChecklists / openItemsOf: hóa đơn thiếu ngày ghi nhận tính 1 lần cho cả kỳ", () => {
  const unmatched = new Map([["2026-10", 2], ["2026-11", 1]]);
  const unclassified = countsByMonth([{ month: "2026-10", n: 1 }, { month: "2026-12", n: 2 }]);
  const oct = checklistOf("2026-10", unmatched, unclassified, 3);
  const nov = checklistOf("2026-11", unmatched, unclassified, 3);
  const dec = checklistOf("2026-12", unmatched, unclassified, 3);
  assert.deepEqual(oct, { unmatchedBank: 2, invoicesNoDate: 3, unclassifiedExpenses: 1 });
  assert.deepEqual(dec, { unmatchedBank: 0, invoicesNoDate: 3, unclassifiedExpenses: 2 });
  assert.equal(openItemsOf(oct), 6);
  assert.deepEqual(sumChecklists([oct, nov, dec]), { unmatchedBank: 3, invoicesNoDate: 3, unclassifiedExpenses: 3 });
  assert.deepEqual(sumChecklists([]), { unmatchedBank: 0, invoicesNoDate: 0, unclassifiedExpenses: 0 });
});

test("lockLogReason: nhật ký LOCK ghi chi tiết mục còn tồn; không còn mục nào → null", () => {
  assert.equal(
    lockLogReason({ unmatchedBank: 2, invoicesNoDate: 0, unclassifiedExpenses: 1 }, labels),
    "Giao dịch ngân hàng chưa khớp: 2 · Khoản chi chưa phân loại: 1",
  );
  assert.equal(lockLogReason({ unmatchedBank: 0, invoicesNoDate: 0, unclassifiedExpenses: 0 }, labels), null);
});

test("trạng thái kỳ: Đang mở → Đã khóa → Chờ duyệt mở (kỳ vẫn khóa)", () => {
  assert.equal(periodStateOf(false, false), "OPEN");
  assert.equal(periodStateOf(true, false), "LOCKED");
  assert.equal(periodStateOf(true, true), "PENDING");
  // Dữ liệu lệch (yêu cầu chờ nhưng kỳ đã mở) → coi là đang mở.
  assert.equal(periodStateOf(false, true), "OPEN");
});

const finance: PeriodCloseViewer = { userId: "fin", canManage: true, canApprove: false };
const ceo: PeriodCloseViewer = { userId: "ceo", canManage: true, canApprove: true };
const viewerOnly: PeriodCloseViewer = { userId: "acc", canManage: false, canApprove: false };
const pending: ReopenPending = { id: "r1", requesterId: "fin", requesterName: "Finance", reason: "Sửa hóa đơn", requestedAt: "2026-12-30T01:00:00.000Z" };

test("periodRowAbilities: nút theo trạng thái + quyền (người xin không tự duyệt)", () => {
  // Kỳ đang mở: ai cũng rà checklist; chỉ finance.manage khóa.
  assert.deepEqual(periodRowAbilities("OPEN", null, finance), { checklist: true, lock: true, requestReopen: false, decide: false, waiting: false });
  assert.deepEqual(periodRowAbilities("OPEN", null, viewerOnly), { checklist: true, lock: false, requestReopen: false, decide: false, waiting: false });
  // Đã khóa: finance.manage xin mở lại; người chỉ xem không có nút.
  assert.equal(periodRowAbilities("LOCKED", null, finance).requestReopen, true);
  assert.equal(periodRowAbilities("LOCKED", null, viewerOnly).requestReopen, false);
  assert.equal(periodRowAbilities("LOCKED", null, finance).lock, false);
  // Chờ duyệt: CEO khác người xin → Duyệt / Từ chối; người xin → "Đã gửi"; không ai xin thêm được.
  assert.equal(periodRowAbilities("PENDING", pending, ceo).decide, true);
  assert.equal(periodRowAbilities("PENDING", pending, ceo).requestReopen, false);
  assert.equal(periodRowAbilities("PENDING", pending, finance).decide, false);
  assert.equal(periodRowAbilities("PENDING", pending, finance).waiting, true);
  assert.equal(periodRowAbilities("PENDING", { ...pending, requesterId: "ceo" }, ceo).decide, false);
});

test("reopenRequestProblem: kỳ phải đang khóa, không tạo trùng yêu cầu chờ duyệt", () => {
  assert.equal(reopenRequestProblem(true, false), null);
  assert.equal(reopenRequestProblem(false, false), "notLocked");
  assert.equal(reopenRequestProblem(true, true), "pending");
});

test("reopenDecisionProblem: yêu cầu đã xử lý → lỗi; người xin không tự duyệt", () => {
  assert.equal(reopenDecisionProblem({ status: "CHO_DUYET", requesterId: "fin" }, "ceo"), null);
  assert.equal(reopenDecisionProblem({ status: "DA_DUYET", requesterId: "fin" }, "ceo"), "processed");
  assert.equal(reopenDecisionProblem({ status: "TU_CHOI", requesterId: "fin" }, "ceo"), "processed");
  assert.equal(reopenDecisionProblem({ status: "CHO_DUYET", requesterId: "ceo" }, "ceo"), "self");
  // Người xin đã bị xoá (requesterId null) → CEO vẫn duyệt được.
  assert.equal(reopenDecisionProblem({ status: "CHO_DUYET", requesterId: null }, "ceo"), null);
});

test("lý do xin mở lại bắt buộc; ghi chú duyệt: bắt buộc khi từ chối, ≤ 1000 ký tự", () => {
  assert.equal(normalizeReopenReason("  Sửa HĐ  "), "Sửa HĐ");
  assert.equal(normalizeReopenReason("   "), null);
  assert.equal(normalizeReopenReason(undefined), null);
  assert.equal(normalizeDecisionNote("", false), null);
  assert.equal(normalizeDecisionNote(undefined, false), null);
  assert.equal(normalizeDecisionNote("  ok ", false), "ok");
  assert.equal(normalizeDecisionNote("   ", true), undefined);
  assert.equal(normalizeDecisionNote(null, true), undefined);
  assert.equal(normalizeDecisionNote("Chưa đủ chứng từ", true), "Chưa đủ chứng từ");
  assert.equal(normalizeDecisionNote("x".repeat(1001), false), undefined);
  assert.equal(normalizeDecisionNote(5, false), undefined);
});

test("checklistHrefs: link tới nơi xử lý theo khoảng ngày của kỳ", () => {
  const h = checklistHrefs(["2026-10", "2026-11", "2026-12"]);
  assert.equal(h.unmatchedBank, "/finance?tab=bank&from=2026-10-01&to=2026-12-31");
  assert.equal(h.unclassifiedExpenses, "/finance?tab=expense&sub=expenses&from=2026-10-01&to=2026-12-31");
  assert.equal(h.invoicesNoDate, "/finance?tab=revenue&sub=invoices");
  assert.equal(checklistHrefs(["2027-02"]).unmatchedBank, "/finance?tab=bank&from=2027-02-01&to=2027-02-28");
});
