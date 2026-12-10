import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CREATOR_STATUSES,
  canMoveCreator,
  canSeeCreatorFee,
  creatorMissingPostUrl,
  mergeCreatorFeeOnSave,
  nextSortOrder,
  redactCreatorFee,
  summarizeCreators,
  type CreatorCardFacts,
  type CreatorStatus,
} from "./creator-booking-model";

const card = (status: CreatorStatus, over: Partial<CreatorCardFacts> = {}): CreatorCardFacts => ({
  status,
  postUrl: null,
  feeVnd: null,
  feeVisible: true,
  ...over,
});

test("AC1: kéo 1 thẻ qua đủ 6 cột — mỗi bước số đếm cột đổi đúng, 5 lần chuyển", () => {
  let status: CreatorStatus = "BRIEF";
  const moves: [CreatorStatus, CreatorStatus][] = [];
  for (const to of CREATOR_STATUSES.slice(1)) {
    assert.equal(canMoveCreator(status, to), true);
    moves.push([status, to]);
    status = to;
    const s = summarizeCreators([card(status, { postUrl: "https://tiktok.com/@a/1" })]);
    assert.equal(s.byStatus[to], 1);
    assert.equal(s.total, 1);
    for (const other of CREATOR_STATUSES) if (other !== to) assert.equal(s.byStatus[other], 0);
  }
  assert.equal(moves.length, 5);
});

test("chuyển lùi / nhảy cột được; cùng cột hoặc trạng thái lạ bị từ chối", () => {
  assert.equal(canMoveCreator("REPORTED", "BRIEF"), true);
  assert.equal(canMoveCreator("BRIEF", "POSTED"), true);
  assert.equal(canMoveCreator("BRIEF", "BRIEF"), false);
  assert.equal(canMoveCreator("BRIEF", "DONE"), false);
  assert.equal(canMoveCreator("BRIEF", null), false);
});

test("AC2: Đăng mà thiếu link bài → cờ, nhập link → mất cờ", () => {
  assert.equal(creatorMissingPostUrl({ status: "POSTED", postUrl: null }), true);
  assert.equal(creatorMissingPostUrl({ status: "POSTED", postUrl: "  " }), true);
  assert.equal(creatorMissingPostUrl({ status: "REPORTED", postUrl: "" }), true);
  assert.equal(creatorMissingPostUrl({ status: "APPROVED", postUrl: null }), false);
  const before = summarizeCreators([card("POSTED"), card("BRIEF")]);
  assert.equal(before.missingPostUrl, 1);
  const after = summarizeCreators([card("POSTED", { postUrl: "https://fb.com/p/1" }), card("BRIEF")]);
  assert.equal(after.missingPostUrl, 0);
});

test("AC3: chi phí đã duyệt chỉ cộng thẻ Duyệt / Đăng / Báo cáo", () => {
  const s = summarizeCreators([card("APPROVED", { feeVnd: 5_000_000 }), card("SAMPLE", { feeVnd: 3_000_000 })]);
  assert.equal(s.approvedCostVnd, 5_000_000);
  const s2 = summarizeCreators([
    card("APPROVED", { feeVnd: 5_000_000 }),
    card("POSTED", { feeVnd: 1_000_000, postUrl: "https://x.com/1" }),
    card("REPORTED", { feeVnd: 2_000_000, postUrl: "https://x.com/2" }),
    card("BRIEF", { feeVnd: 9_000_000 }),
    card("APPROVED", { feeVnd: null }),
  ]);
  assert.equal(s2.approvedCostVnd, 8_000_000);
});

test("AC3: người không thấy phí thẻ nào → chi phí đã duyệt = null (hiện —)", () => {
  const hidden = [card("APPROVED", { feeVnd: null, feeVisible: false }), card("SAMPLE", { feeVnd: null, feeVisible: false })];
  assert.equal(summarizeCreators(hidden).approvedCostVnd, null);
  assert.equal(summarizeCreators([]).approvedCostVnd, null);
  // thấy 1 thẻ (phụ trách dự án) → chỉ cộng thẻ đó
  const mixed = [card("APPROVED", { feeVnd: 2_000_000 }), card("APPROVED", { feeVnd: null, feeVisible: false })];
  assert.equal(summarizeCreators(mixed).approvedCostVnd, 2_000_000);
});

test("quyền xem phí: finance.view hoặc phụ trách dự án của thẻ", () => {
  assert.equal(canSeeCreatorFee({ userId: "u1", financeView: true }, null), true);
  assert.equal(canSeeCreatorFee({ userId: "u1", financeView: false }, "u1"), true);
  assert.equal(canSeeCreatorFee({ userId: "u1", financeView: false }, "u2"), false);
  assert.equal(canSeeCreatorFee({ userId: "u1", financeView: false }, null), false);
});

test("redactCreatorFee bỏ phí + hoa hồng khi không có quyền", () => {
  const raw = { id: "c1", feeVnd: 5_000_000, commissionPct: 10 };
  assert.deepEqual(redactCreatorFee(raw, false), { id: "c1", feeVnd: null, commissionPct: null, feeVisible: false });
  assert.deepEqual(redactCreatorFee(raw, true), { ...raw, feeVisible: true });
});

test("lưu thẻ khi không được xem phí → giữ phí cũ, không xoá", () => {
  const prev = { feeVnd: 5_000_000, commissionPct: 10 };
  assert.deepEqual(mergeCreatorFeeOnSave({ feeVnd: null, commissionPct: null }, prev, false), prev);
  assert.deepEqual(mergeCreatorFeeOnSave({ feeVnd: 1, commissionPct: 1 }, prev, false), prev);
  assert.deepEqual(mergeCreatorFeeOnSave({ feeVnd: 1, commissionPct: 1 }, null, false), { feeVnd: null, commissionPct: null });
  assert.deepEqual(mergeCreatorFeeOnSave({ feeVnd: 1, commissionPct: 2 }, prev, true), { feeVnd: 1, commissionPct: 2 });
});

test("nextSortOrder đặt thẻ cuối cột đích", () => {
  assert.equal(nextSortOrder([]), 0);
  assert.equal(nextSortOrder([0, 3, 1]), 4);
});
