import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canEditVersion,
  canMarkDelivered,
  canReviewVersion,
  canStartProduction,
  canSubmitVersion,
  nextVersionNo,
  overRevisionQuota,
  reviewRounds,
  summarizeVideos,
  videoStatusAfterReview,
  type VideoFacts,
} from "./video-booking-model";

const video = (over: Partial<VideoFacts> = {}): VideoFacts => ({ status: "IN_PRODUCTION", reviewerUserId: "rev", versions: [], ...over });

test("AC4: duyệt v1 rồi gửi v2 → v1 vẫn khoá, số vòng = 2, video về Chờ duyệt", () => {
  let v = video({ versions: [{ id: "v1", versionNo: 1, reviewStatus: "PENDING" }], status: "PENDING_REVIEW" });
  assert.deepEqual(canReviewVersion(v, "v1", "rev"), { ok: true });
  v = { ...v, status: videoStatusAfterReview("APPROVED"), versions: [{ id: "v1", versionNo: 1, reviewStatus: "APPROVED" }] };
  assert.equal(v.status, "APPROVED");
  assert.deepEqual(canSubmitVersion(v), { ok: true });
  assert.equal(nextVersionNo(v.versions), 2);
  v = { ...v, status: "PENDING_REVIEW", versions: [...v.versions, { id: "v2", versionNo: 2, reviewStatus: "PENDING" }] };
  assert.equal(v.versions[0].reviewStatus, "APPROVED");
  assert.equal(reviewRounds(v.versions), 2);
  assert.deepEqual(canEditVersion(v.versions[0]), { ok: false, error: "err.video.versionLocked" });
  assert.deepEqual(canEditVersion(v.versions[1]), { ok: true });
});

test("AC5: quota sửa = 0, gửi v2 → vẫn gửi được, có cờ vượt quota", () => {
  const v = video({ status: "CHANGES_REQUESTED", versions: [{ id: "v1", versionNo: 1, reviewStatus: "CHANGES_REQUESTED" }] });
  assert.deepEqual(canSubmitVersion(v), { ok: true });
  assert.equal(overRevisionQuota(1, 0), false);
  assert.equal(overRevisionQuota(2, 0), true);
  assert.equal(overRevisionQuota(3, 2), false);
  assert.equal(overRevisionQuota(4, 2), true);
});

test("AC6: người không phải người duyệt bấm Duyệt → từ chối", () => {
  const v = video({ status: "PENDING_REVIEW", versions: [{ id: "v1", versionNo: 1, reviewStatus: "PENDING" }] });
  assert.deepEqual(canReviewVersion(v, "v1", "other"), { ok: false, error: "err.video.notReviewer" });
  assert.deepEqual(canReviewVersion(video({ reviewerUserId: null }), "v1", "rev"), { ok: false, error: "err.video.notReviewer" });
});

test("duyệt bản không phải bản đang chờ → từ chối", () => {
  const v = video({
    versions: [
      { id: "v1", versionNo: 1, reviewStatus: "APPROVED" },
      { id: "v2", versionNo: 2, reviewStatus: "CHANGES_REQUESTED" },
    ],
  });
  assert.deepEqual(canReviewVersion(v, "v1", "rev"), { ok: false, error: "err.video.versionLocked" });
  assert.deepEqual(canReviewVersion(v, "v2", "rev"), { ok: false, error: "err.video.notPending" });
  assert.deepEqual(canReviewVersion(v, "nope", "rev"), { ok: false, error: "err.video.notPending" });
});

test("gửi bản: chặn khi chưa có người duyệt, đang có bản chờ, hoặc đã bàn giao", () => {
  assert.deepEqual(canSubmitVersion(video({ reviewerUserId: null })), { ok: false, error: "err.video.noReviewer" });
  assert.deepEqual(canSubmitVersion(video({ versions: [{ id: "v1", versionNo: 1, reviewStatus: "PENDING" }] })), {
    ok: false,
    error: "err.video.pendingExists",
  });
  assert.deepEqual(canSubmitVersion(video({ status: "DELIVERED" })), { ok: false, error: "err.video.delivered" });
  assert.deepEqual(canSubmitVersion(video({ status: "BRIEF" })), { ok: true });
});

test("số phiên bản kế tiếp = lớn nhất + 1", () => {
  assert.equal(nextVersionNo([]), 1);
  assert.equal(nextVersionNo([{ versionNo: 1 }, { versionNo: 3 }]), 4);
});

test("bắt đầu sản xuất chỉ từ Brief; bàn giao chỉ khi Đã duyệt", () => {
  assert.deepEqual(canStartProduction({ status: "BRIEF" }), { ok: true });
  assert.equal(canStartProduction({ status: "IN_PRODUCTION" }).ok, false);
  assert.deepEqual(canMarkDelivered({ status: "APPROVED" }), { ok: true });
  assert.deepEqual(canMarkDelivered({ status: "PENDING_REVIEW" }), { ok: false, error: "err.video.notApproved" });
});

test("số video theo trạng thái + ngày bàn giao kế tiếp theo giờ VN", () => {
  // 2026-12-09 18:30 UTC = 2026-12-10 01:30 giờ VN → hôm nay = 2026-12-10
  const now = new Date("2026-12-09T18:30:00Z");
  const s = summarizeVideos(
    [
      { status: "BRIEF", dueDate: "2026-12-09" }, // đã qua
      { status: "PENDING_REVIEW", dueDate: "2026-12-12" },
      { status: "DELIVERED", dueDate: "2026-12-10" }, // đã bàn giao → bỏ
      { status: "APPROVED", dueDate: "2026-12-10" },
      { status: "IN_PRODUCTION", dueDate: null },
    ],
    now,
  );
  assert.equal(s.total, 5);
  assert.equal(s.byStatus.BRIEF, 1);
  assert.equal(s.byStatus.DELIVERED, 1);
  assert.equal(s.byStatus.CHANGES_REQUESTED, 0);
  assert.equal(s.nextDueDate, "2026-12-10");
  assert.equal(summarizeVideos([{ status: "DELIVERED", dueDate: "2027-01-01" }], now).nextDueDate, null);
  assert.equal(summarizeVideos([], now).nextDueDate, null);
});

test("xoá bản chưa duyệt: video Chờ duyệt về theo bản còn lại", async () => {
  const { videoStatusAfterVersionRemoved } = await import("./video-booking-model");
  assert.equal(videoStatusAfterVersionRemoved("PENDING_REVIEW", []), "IN_PRODUCTION");
  assert.equal(videoStatusAfterVersionRemoved("PENDING_REVIEW", [{ versionNo: 1, reviewStatus: "APPROVED" }]), "APPROVED");
  assert.equal(
    videoStatusAfterVersionRemoved("PENDING_REVIEW", [
      { versionNo: 1, reviewStatus: "APPROVED" },
      { versionNo: 2, reviewStatus: "CHANGES_REQUESTED" },
    ]),
    "CHANGES_REQUESTED",
  );
  assert.equal(videoStatusAfterVersionRemoved("CHANGES_REQUESTED", [{ versionNo: 1, reviewStatus: "CHANGES_REQUESTED" }]), "CHANGES_REQUESTED");
});
