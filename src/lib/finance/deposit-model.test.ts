import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cashAssetsAt,
  cdPremiumOf,
  closeMatchOf,
  depositFlowKindOf,
  depositFlowOfTxn,
  depositFlowsByMonth,
  depositFlowsOf,
  depositHeldAt,
  depositKindOf,
  depositListOf,
  depositNumberOf,
  maturityOf,
  planDepositSync,
  resolveDepositStatus,
  txnOptionsFor,
  type DepositValueLike,
  type SyncDeposit,
  type SyncTxn,
} from "./deposit-model";

const txn = (p: Partial<SyncTxn> & Pick<SyncTxn, "id" | "date" | "amount">): SyncTxn => ({
  code: `BNK-${p.id}`,
  direction: "OUT",
  account: "19036000000000",
  counterAccount: null,
  counterparty: null,
  content: null,
  cashflowCategory: "Gửi tiền có kỳ hạn",
  ...p,
});

test("OGS-449: nhận diện Phân loại dòng tiền — không dấu, hoa thường tuỳ ý; loại khác → null", () => {
  assert.equal(depositFlowKindOf("Gửi tiền có kỳ hạn"), "OPEN");
  assert.equal(depositFlowKindOf("GUI TIEN CO KY HAN"), "OPEN");
  assert.equal(depositFlowKindOf("Gửi tiền có kỳ hạn".normalize("NFD")), "OPEN");
  assert.equal(depositFlowKindOf("Tất toán tiền gửi"), "CLOSE");
  assert.equal(depositFlowKindOf(" tat toan tien gui "), "CLOSE");
  assert.equal(depositFlowKindOf("Thu khách hàng"), null);
  assert.equal(depositFlowKindOf("Lãi tiền gửi"), null);
  assert.equal(depositFlowKindOf(null), null);
  // Sai chiều (mở mà tiền vào) → không tách khỏi Thu / Chi thực tế.
  assert.equal(depositFlowOfTxn({ cashflowCategory: "Gửi tiền có kỳ hạn", direction: "IN" }), null);
  assert.equal(depositFlowOfTxn({ cashflowCategory: "Tất toán tiền gửi", direction: "IN" }), "CLOSE");
});

test("OGS-449: loại khoản + số sổ đọc từ nội dung (bỏ số tài khoản của chính giao dịch)", () => {
  assert.equal(depositKindOf("Chuyen nhuong CCTG Bao Loc"), "CD");
  assert.equal(depositKindOf("Mua chứng chỉ tiền gửi"), "CD");
  assert.equal(depositKindOf("Gui tiet kiem online"), "SAVINGS");
  assert.equal(depositNumberOf("19036000000000 gui tiet kiem so 14901134446005", ["19036000000000"]), "14901134446005");
  assert.equal(depositNumberOf("GD 03112026 so 123"), null);
  assert.equal(depositNumberOf(null), null);
});

test("OGS-449: ghép tất toán theo số sổ — đúng 1 khoản; không thấy / nhiều khoản → null", () => {
  const c = [
    { id: "a", number: "14901134446005", openDate: "2026-11-03" },
    { id: "b", number: "14901134447001", openDate: "2026-11-03" },
  ];
  assert.equal(closeMatchOf({ content: "Tat toan so TK 14901134447001", counterAccount: null, date: "2026-12-03" }, c), "b");
  assert.equal(closeMatchOf({ content: "Tat toan tien gui", counterAccount: "14901134446005", date: "2026-12-03" }, c), "a");
  assert.equal(closeMatchOf({ content: "Tat toan tien gui", counterAccount: null, date: "2026-12-03" }, c), null);
  // Ngày tất toán trước ngày mở → không ghép.
  assert.equal(closeMatchOf({ content: "14901134447001", counterAccount: null, date: "2026-10-01" }, c), null);
});

test("OGS-449: nhập sheet 05 — mở → khoản Đang giữ; tất toán thấy số sổ → Đã tất toán + lãi; không thấy → Chưa ghép", () => {
  const txns = [
    txn({ id: "o1", date: "2026-11-03", amount: 30_000_000, content: "Gui tiet kiem online 14901134446005" }),
    txn({ id: "o2", date: "2026-11-03", amount: 202_548_000, content: "Chuyen nhuong CCTG Bao Loc" }),
    txn({ id: "c1", date: "2026-12-03", amount: 30_150_000, direction: "IN", cashflowCategory: "Tất toán tiền gửi", content: "Tat toan 14901134446005" }),
    txn({ id: "c2", date: "2026-12-05", amount: 5_000_000, direction: "IN", cashflowCategory: "Tất toán tiền gửi", content: "Tat toan tien gui" }),
    txn({ id: "x", date: "2026-12-05", amount: 1_000, cashflowCategory: "Chi phí" }),
  ];
  const p = planDepositSync(txns, []);
  assert.equal(p.creates.length, 2);
  const [s, cd] = p.creates;
  assert.deepEqual(
    { kind: s.kind, number: s.number, status: s.status, principal: s.principal, openDate: s.openDate, closeTxnId: s.closeTxnId, closedDate: s.closedDate, interest: s.interestReceived },
    { kind: "SAVINGS", number: "14901134446005", status: "CLOSED", principal: 30_000_000, openDate: "2026-11-03", closeTxnId: "c1", closedDate: "2026-12-03", interest: 150_000 },
  );
  assert.deepEqual({ kind: cd.kind, number: cd.number, status: cd.status, principal: cd.principal }, { kind: "CD", number: null, status: "HOLDING", principal: 202_548_000 });
  assert.deepEqual(p.unmatched, ["c2"]);
  assert.equal(p.updates.length, 0);
});

test("OGS-449 (AC4): nhập lại — giao dịch đã gắn khoản chỉ cập nhật, không tạo khoản mới", () => {
  const txns = [
    txn({ id: "o1", date: "2026-11-03", amount: 30_000_000, content: "Gui tiet kiem 14901134446005" }),
    txn({ id: "o2", date: "2026-11-04", amount: 10_000_000, content: "Gui tiet kiem 14901134447001" }),
  ];
  const deposits: SyncDeposit[] = [
    { id: "d1", kind: "SAVINGS", number: "14901134446005", status: "HOLDING", openDate: "2026-11-03", principal: 30_000_000, interestReceived: 0, openTxnId: "o1", closeTxnId: null, closedDate: null },
    { id: "d2", kind: "SAVINGS", number: "14901134447001", status: "HOLDING", openDate: "2026-11-03", principal: 9_000_000, interestReceived: 0, openTxnId: "o2", closeTxnId: null, closedDate: null },
  ];
  const p = planDepositSync(txns, deposits);
  assert.equal(p.creates.length, 0);
  assert.deepEqual(p.updates, [{ id: "d2", data: { principal: 10_000_000, openDate: "2026-11-04" } }]);
  // Chạy lại lần nữa với số đã đúng → không có gì.
  const again = planDepositSync(txns, [deposits[0], { ...deposits[1], principal: 10_000_000, openDate: "2026-11-04" }]);
  assert.deepEqual(again, { creates: [], updates: [], unmatched: [] });
});

test("OGS-449: sổ mở trước 2026 (chỉ có giao dịch tất toán, thấy số sổ) → khoản Đã tất toán, ngày mở trống, gốc = tất toán − lãi sheet 03", () => {
  const close = txn({ id: "c9", date: "2026-03-10", amount: 50_400_000, direction: "IN", cashflowCategory: "Tất toán tiền gửi", content: "TAT TOAN 14901100000001" });
  const p = planDepositSync([{ ...close, interest: 400_000 }], []);
  assert.equal(p.creates.length, 1);
  const d = p.creates[0];
  assert.deepEqual(
    { status: d.status, openDate: d.openDate, openTxnId: d.openTxnId, principal: d.principal, interest: d.interestReceived, closeTxnId: d.closeTxnId },
    { status: "CLOSED", openDate: null, openTxnId: null, principal: 50_000_000, interest: 400_000, closeTxnId: "c9" },
  );
  // Không tìm được lãi → gốc để trống.
  assert.equal(planDepositSync([close], []).creates[0].principal, null);
  // Nhập lại → không tạo lần 2.
  const again = planDepositSync([close], [{ id: "d9", kind: "SAVINGS", number: "14901100000001", status: "CLOSED", openDate: null, principal: null, interestReceived: 0, openTxnId: null, closeTxnId: "c9", closedDate: "2026-03-10" }]);
  assert.deepEqual(again, { creates: [], updates: [], unmatched: [] });
});

test("OGS-449: đang giữ tại ngày cuối kỳ — đã mở tới ngày đó, chưa tất toán tới ngày đó", () => {
  const d = { status: "CLOSED" as const, openDate: "2026-11-03", closedDate: "2026-12-03" };
  assert.equal(depositHeldAt(d, "2026-10-31"), false);
  assert.equal(depositHeldAt(d, "2026-11-30"), true);
  assert.equal(depositHeldAt(d, "2026-12-31"), false);
  assert.equal(depositHeldAt({ status: "HOLDING", openDate: null, closedDate: null }, "2026-01-31"), true);
  assert.equal(depositHeldAt({ status: "CLOSED", openDate: null, closedDate: null }, "2026-12-31"), false);
});

// Dữ liệu 2026 theo spec: 2 sổ tiết kiệm 30tr + 10tr (03/11), 3 CCTG 202.548.000 (03/11) + 50.527.500 (16/12) + 101.649.000 (29/12).
const held2026 = (faces: (number | null)[]): DepositValueLike[] => [
  { kind: "SAVINGS", status: "HOLDING", openDate: "2026-11-03", closedDate: null, principal: 30_000_000, faceValue: null },
  { kind: "SAVINGS", status: "HOLDING", openDate: "2026-11-03", closedDate: null, principal: 10_000_000, faceValue: null },
  { kind: "CD", status: "HOLDING", openDate: "2026-11-03", closedDate: null, principal: 202_548_000, faceValue: faces[0] },
  { kind: "CD", status: "HOLDING", openDate: "2026-12-16", closedDate: null, principal: 50_527_500, faceValue: faces[1] },
  { kind: "CD", status: "HOLDING", openDate: "2026-12-29", closedDate: null, principal: 101_649_000, faceValue: faces[2] },
  { kind: "SAVINGS", status: "CLOSED", openDate: null, closedDate: "2026-06-01", principal: 20_000_000, faceValue: null },
];

test("OGS-449 (AC2): cả năm 2026, đủ mệnh giá 3 CCTG → 122.398.802 · 40.000.000 · 350.000.000 · Tổng 512.398.802", () => {
  const a = cashAssetsAt(122_398_802, held2026([200_000_000, 50_000_000, 100_000_000]), "2026-12-31");
  assert.deepEqual(
    { checking: a.checking, savings: a.savings, cd: a.cd, total: a.total, missing: a.cdMissingFace, sc: a.savingsCount, cc: a.cdCount },
    { checking: 122_398_802, savings: 40_000_000, cd: 350_000_000, total: 512_398_802, missing: 0, sc: 2, cc: 3 },
  );
});

test("OGS-449 (AC2b): CCTG chưa có mệnh giá → lấy tạm giá mua dòng đó + đếm 'Chưa có mệnh giá'", () => {
  const a = cashAssetsAt(122_398_802, held2026([200_000_000, null, null]), "2026-12-31");
  assert.equal(a.cd, 200_000_000 + 50_527_500 + 101_649_000);
  assert.equal(a.cdMissingFace, 2);
  const none = cashAssetsAt(122_398_802, held2026([null, null, null]), "2026-12-31");
  assert.equal(none.cd, 354_724_500);
  assert.equal(none.savings + none.cd, 394_724_500);
  // Chưa có số dư tài khoản thanh toán → Tổng tiền null.
  assert.equal(cashAssetsAt(null, held2026([null, null, null]), "2026-12-31").total, null);
});

test("OGS-449 (AC5): tháng 11/2026 → chỉ khoản đã mở tới 30/11 (2 sổ + CCTG 03/11)", () => {
  const a = cashAssetsAt(100, held2026([null, null, null]), "2026-11-30");
  assert.equal(a.savings, 40_000_000);
  assert.equal(a.cd, 202_548_000);
  assert.equal(a.cdCount, 1);
  // Tháng 5/2026: sổ tất toán 01/06 còn đang giữ.
  assert.equal(cashAssetsAt(0, held2026([null, null, null]), "2026-05-31").savings, 20_000_000);
});

test("OGS-449: chênh lệch CCTG = giá mua − mệnh giá; thiếu → null", () => {
  assert.equal(cdPremiumOf({ kind: "CD", principal: 202_548_000, faceValue: 200_000_000 }), 2_548_000);
  assert.equal(cdPremiumOf({ kind: "CD", principal: 202_548_000, faceValue: null }), null);
  assert.equal(cdPremiumOf({ kind: "SAVINGS", principal: 1, faceValue: 1 }), null);
});

test("OGS-449 (AC3): tiền chuyển vào / tất toán tiền gửi theo kỳ và theo tháng", () => {
  const t = [
    { date: "2026-11-03", direction: "OUT", amount: 242_548_000, cashflowCategory: "Gửi tiền có kỳ hạn" },
    { date: "2026-12-03", direction: "IN", amount: 30_150_000, cashflowCategory: "Tất toán tiền gửi" },
    { date: "2026-12-05", direction: "OUT", amount: 9, cashflowCategory: "Chi phí" },
  ];
  assert.deepEqual(depositFlowsOf(t, "2026-12-01", "2026-12-31"), { toDeposit: 0, fromDeposit: 30_150_000 });
  assert.deepEqual(depositFlowsOf(t), { toDeposit: 242_548_000, fromDeposit: 30_150_000 });
  const m = depositFlowsByMonth(t);
  assert.deepEqual(m.get("2026-11"), { toDeposit: 242_548_000, fromDeposit: 0 });
  assert.deepEqual(m.get("2026-12"), { toDeposit: 0, fromDeposit: 30_150_000 });
});

test("OGS-449: danh sách lọc Đang giữ / Đã tất toán, Đang giữ trước; đáo hạn gợi ý; trạng thái khi sửa tay", () => {
  const rows = [
    { id: "1", status: "CLOSED" as const, openDate: "2026-01-01", closedDate: "2026-03-01", number: "a" },
    { id: "2", status: "HOLDING" as const, openDate: "2026-11-03", closedDate: null, number: "b" },
    { id: "3", status: "HOLDING" as const, openDate: "2026-12-29", closedDate: null, number: "c" },
  ];
  assert.deepEqual(depositListOf(rows, "ALL").map((r) => r.id), ["3", "2", "1"]);
  assert.deepEqual(depositListOf(rows, "HOLDING").map((r) => r.id), ["3", "2"]);
  assert.deepEqual(depositListOf(rows, "CLOSED").map((r) => r.id), ["1"]);
  assert.equal(maturityOf("2026-11-30", 3), "2027-02-28");
  assert.equal(maturityOf("2026-11-03", 12), "2027-11-03");
  assert.equal(maturityOf(null, 3), null);
  assert.deepEqual(resolveDepositStatus({ status: "HOLDING", closedDate: null, closeTxnDate: "2026-12-03" }), { status: "CLOSED", closedDate: "2026-12-03" });
  assert.deepEqual(resolveDepositStatus({ status: "CLOSED", closedDate: null, closeTxnDate: null }), { error: "closedDateRequired" });
  assert.deepEqual(resolveDepositStatus({ status: "HOLDING", closedDate: "2026-12-03", closeTxnDate: null }), { status: "HOLDING", closedDate: null });
  const opts = [
    { id: "t1", code: "BNK-1", date: "2026-11-03", amount: 1, content: null, depositId: null },
    { id: "t2", code: "BNK-2", date: "2026-11-03", amount: 1, content: null, depositId: "d1" },
    { id: "t3", code: "BNK-3", date: "2026-11-03", amount: 1, content: null, depositId: "d2" },
  ];
  assert.deepEqual(txnOptionsFor(opts, "d1").map((o) => o.id), ["t1", "t2"]);
  assert.deepEqual(txnOptionsFor(opts, null).map((o) => o.id), ["t1"]);
});
