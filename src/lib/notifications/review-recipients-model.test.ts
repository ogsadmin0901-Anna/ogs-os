import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isReviewTurn,
  reviewQueueRecipients,
  reviewTurnRecipients,
  type ReviewItemFacts,
  type ReviewerFacts,
} from "./review-recipients-model";

const CEOS = ["ceo1", "ceo2"];
const NOBODY: ReviewerFacts = { id: null, isCeo: false };
const MANAGER: ReviewerFacts = { id: "mgr", isCeo: false };
const CEO_REVIEWER: ReviewerFacts = { id: "ceo1", isCeo: true };

const finItem: ReviewItemFacts = { assigneeId: "sang", assigneeIsAgent: false, spaceType: "HR_FIN", area: "FINANCE", workspace: "finance_legal" };
const productItem: ReviewItemFacts = { assigneeId: "sang", assigneeIsAgent: false, spaceType: "PRODUCT", area: "PRODUCT", workspace: "product" };

const enter = (prevReviewerId: string | null, nextReviewerId: string | null) => ({
  prevStatus: "IN_PROGRESS",
  nextStatus: "IN_REVIEW",
  prevReviewerId,
  nextReviewerId,
});

test("AC1: lệnh thanh toán tạo thẳng ở Chờ duyệt, ô Người duyệt trống → mọi người có vai CEO", () => {
  const got = reviewTurnRecipients({
    actorId: "sang",
    change: { prevStatus: null, nextStatus: "IN_REVIEW", prevReviewerId: null, nextReviewerId: null },
    item: finItem,
    prevReviewer: NOBODY,
    nextReviewer: NOBODY,
    ceoIds: CEOS,
  });
  assert.deepEqual(got.sort(), ["ceo1", "ceo2"]);
});

test("việc Tài chính / Nhân sự ngoài space HR & FIN (Không gian hoặc workspace) không có Người duyệt → CEO", () => {
  for (const item of [
    { ...productItem, area: "FINANCE" },
    { ...productItem, area: "PEOPLE" },
    { ...productItem, workspace: "finance_legal" },
    { ...productItem, workspace: "people" },
  ]) {
    assert.deepEqual(reviewQueueRecipients(item, NOBODY, CEOS).sort(), ["ceo1", "ceo2"]);
  }
});

test("việc thường không có Người duyệt → không ai (hàng chờ CEO không lấy việc này)", () => {
  assert.deepEqual(reviewQueueRecipients(productItem, NOBODY, CEOS), []);
});

test("việc có Người duyệt → người đó (AC2)", () => {
  assert.deepEqual(reviewQueueRecipients(productItem, MANAGER, CEOS), ["mgr"]);
  assert.deepEqual(reviewQueueRecipients(productItem, CEO_REVIEWER, CEOS), ["ceo1"]);
});

test("AC4: duyệt 2 cấp, trưởng phòng là Người duyệt (việc Tài chính ngoài HR & FIN) → chỉ trưởng phòng, CEO chưa được báo", () => {
  const item = { ...productItem, area: "FINANCE" };
  assert.deepEqual(reviewQueueRecipients(item, MANAGER, CEOS), ["mgr"]);
});

test("HR & FIN có Người duyệt (trình thẳng CEO) → Người duyệt + mọi CEO", () => {
  assert.deepEqual(reviewQueueRecipients(finItem, MANAGER, CEOS).sort(), ["ceo1", "ceo2", "mgr"]);
  assert.deepEqual(reviewQueueRecipients(finItem, CEO_REVIEWER, CEOS).sort(), ["ceo1", "ceo2"]);
});

test("người làm không tự duyệt; việc của Agent không vào hàng chờ CEO", () => {
  assert.deepEqual(reviewQueueRecipients({ ...finItem, assigneeId: "ceo2" }, NOBODY, CEOS), ["ceo1"]);
  assert.deepEqual(reviewQueueRecipients({ ...finItem, assigneeId: "bot", assigneeIsAgent: true }, NOBODY, CEOS), []);
});

test("người thao tác không tự báo mình", () => {
  const got = reviewTurnRecipients({ actorId: "ceo1", change: enter(null, null), item: finItem, prevReviewer: NOBODY, nextReviewer: NOBODY, ceoIds: CEOS });
  assert.deepEqual(got, ["ceo2"]);
  const self = reviewTurnRecipients({ actorId: "mgr", change: enter("mgr", "mgr"), item: productItem, prevReviewer: MANAGER, nextReviewer: MANAGER, ceoIds: CEOS });
  assert.deepEqual(self, []);
});

test("AC2: đang Chờ duyệt đổi Người duyệt → chỉ người mới, người cũ không nhận", () => {
  const change = { prevStatus: "IN_REVIEW", nextStatus: "IN_REVIEW", prevReviewerId: "mgr", nextReviewerId: "x" };
  const got = reviewTurnRecipients({ actorId: "sang", change, item: productItem, prevReviewer: MANAGER, nextReviewer: { id: "x", isCeo: false }, ceoIds: CEOS });
  assert.deepEqual(got, ["x"]);
});

test("đổi Người duyệt ở việc HR & FIN → CEO đã được báo lúc vào Chờ duyệt không bị báo lại", () => {
  const change = { prevStatus: "IN_REVIEW", nextStatus: "IN_REVIEW", prevReviewerId: null, nextReviewerId: "mgr" };
  const got = reviewTurnRecipients({ actorId: "sang", change, item: finItem, prevReviewer: NOBODY, nextReviewer: MANAGER, ceoIds: CEOS });
  assert.deepEqual(got, ["mgr"]);
});

test("đổi Người duyệt về trống ở việc Tài chính đang chờ trưởng phòng → CEO giờ thấy việc nên được báo", () => {
  const item = { ...productItem, area: "FINANCE" };
  const change = { prevStatus: "IN_REVIEW", nextStatus: "IN_REVIEW", prevReviewerId: "mgr", nextReviewerId: null };
  const got = reviewTurnRecipients({ actorId: "sang", change, item, prevReviewer: MANAGER, nextReviewer: NOBODY, ceoIds: CEOS });
  assert.deepEqual(got.sort(), ["ceo1", "ceo2"]);
});

test("không phải lượt duyệt: đang Chờ duyệt không đổi người duyệt, hoặc sang trạng thái khác", () => {
  assert.equal(isReviewTurn({ prevStatus: "IN_REVIEW", nextStatus: "IN_REVIEW", prevReviewerId: "a", nextReviewerId: "a" }), false);
  assert.equal(isReviewTurn({ prevStatus: "IN_PROGRESS", nextStatus: "DONE", prevReviewerId: null, nextReviewerId: "a" }), false);
  assert.equal(isReviewTurn(enter("a", "a")), true);
  assert.equal(isReviewTurn({ prevStatus: null, nextStatus: "IN_REVIEW", prevReviewerId: null, nextReviewerId: null }), true);
  const none = reviewTurnRecipients({
    actorId: "sang",
    change: { prevStatus: "IN_PROGRESS", nextStatus: "DONE", prevReviewerId: null, nextReviewerId: null },
    item: finItem,
    prevReviewer: NOBODY,
    nextReviewer: NOBODY,
    ceoIds: CEOS,
  });
  assert.deepEqual(none, []);
});
