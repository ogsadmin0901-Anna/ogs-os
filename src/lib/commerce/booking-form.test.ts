import { test } from "node:test";
import assert from "node:assert/strict";
import { bookingClearHref, dateToYmd, isBookingFiltered, parseBookingFilter, ymdToDate } from "./booking-form";
import { CREATOR_STATUSES, emptyCreatorInput, parseCreatorInput } from "./creator-booking-model";
import { emptyVideoInput, parseReviewInput, parseVersionInput, parseVideoInput } from "./video-booking-model";

// Form + bộ lọc tab KOL / Video (OGS-82 mục 6, 9): lỗi theo ô, link sai dạng báo đúng ô, lọc trạng thái lạ → bỏ.

const creator = (over: Record<string, unknown> = {}) => ({ ...emptyCreatorInput(), customerId: "cus1", projectId: "prj1", creatorName: "Creator A", ...over });
const video = (over: Record<string, unknown> = {}) => ({ ...emptyVideoInput(), customerId: "cus1", projectId: "prj1", title: "Video A", ...over });

test("thẻ creator: hợp lệ tối thiểu (khách, dự án, tên creator)", () => {
  const r = parseCreatorInput(creator());
  assert.equal(r.ok, true);
});

test("thẻ creator: thiếu ô bắt buộc → lỗi đúng ô", () => {
  const r = parseCreatorInput({ ...emptyCreatorInput() });
  assert.equal(r.ok, false);
  if (r.ok) return;
  assert.equal(r.fieldErrors.customerId, "err.required");
  assert.equal(r.fieldErrors.projectId, "err.required");
  assert.equal(r.fieldErrors.creatorName, "err.required");
});

test("mục 9: link bài sai dạng URL → lỗi ở ô postUrl", () => {
  const r = parseCreatorInput(creator({ postUrl: "tiktok.com/abc" }));
  assert.equal(r.ok, false);
  if (!r.ok) assert.deepEqual(r.fieldErrors, { postUrl: "err.url" });
  assert.equal(parseCreatorInput(creator({ postUrl: "https://tiktok.com/@a/video/1" })).ok, true);
});

test("thẻ creator: phí ≥ 0 số nguyên, hoa hồng 0–100 tối đa 2 số lẻ, sample ≥ 0", () => {
  const bad = parseCreatorInput(creator({ feeVnd: -1, commissionPct: 120, sampleQty: -2 }));
  assert.equal(bad.ok, false);
  if (!bad.ok) {
    assert.equal(bad.fieldErrors.feeVnd, "err.negative");
    assert.equal(bad.fieldErrors.commissionPct, "err.pct");
    assert.equal(bad.fieldErrors.sampleQty, "err.negative");
  }
  const decimals = parseCreatorInput(creator({ commissionPct: 10.555 }));
  assert.equal(decimals.ok, false);
  if (!decimals.ok) assert.equal(decimals.fieldErrors.commissionPct, "err.pctDecimals");
  const ok = parseCreatorInput(creator({ feeVnd: 5_000_000, commissionPct: 12.5, sampleQty: 3, sampleSentAt: "2026-12-01" }));
  assert.equal(ok.ok, true);
  const text = parseCreatorInput(creator({ commissionPct: "mười" }));
  assert.equal(text.ok, false);
  if (!text.ok) assert.equal(text.fieldErrors.commissionPct, "err.number");
});

test("thẻ creator: ngày sai → lỗi ô ngày; trường lạ bị từ chối (không lén đổi trạng thái qua form)", () => {
  const r = parseCreatorInput(creator({ sampleSentAt: "01/12/2026" }));
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.fieldErrors.sampleSentAt, "err.date");
  assert.equal(parseCreatorInput(creator({ status: "POSTED" })).ok, false);
});

test("video: sản lượng ≥ 1, quota sửa ≥ 0, người duyệt tuỳ chọn", () => {
  assert.equal(parseVideoInput(video()).ok, true);
  const r = parseVideoInput(video({ outputQty: 0, revisionQuota: -1 }));
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.fieldErrors.outputQty, "err.min1");
    assert.equal(r.fieldErrors.revisionQuota, "err.negative");
  }
  const missing = parseVideoInput(video({ title: " " }));
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.fieldErrors.title, "err.required");
});

test("phiên bản: link file bắt buộc và đúng dạng URL", () => {
  const empty = parseVersionInput({ fileUrl: "", note: "" });
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.fieldErrors.fileUrl, "err.required");
  const bad = parseVersionInput({ fileUrl: "drive/abc", note: "" });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.fieldErrors.fileUrl, "err.url");
  assert.equal(parseVersionInput({ fileUrl: "https://drive.google.com/x", note: "v1" }).ok, true);
});

test("duyệt: chỉ nhận Duyệt / Yêu cầu sửa", () => {
  assert.equal(parseReviewInput({ decision: "APPROVED", note: "" }).ok, true);
  assert.equal(parseReviewInput({ decision: "CHANGES_REQUESTED", note: "sửa màu" }).ok, true);
  assert.equal(parseReviewInput({ decision: "PENDING", note: "" }).ok, false);
});

test("AC7: bộ lọc từ URL — trạng thái phải thuộc tab, id sai dạng bị bỏ", () => {
  const f = parseBookingFilter({ customer: "cus1", pic: "u 1", status: "POSTED", archived: "1" }, CREATOR_STATUSES);
  assert.deepEqual(f, { customerId: "cus1", projectId: "", picUserId: "", status: "POSTED", archived: true });
  assert.equal(parseBookingFilter({ status: "DELIVERED" }, CREATOR_STATUSES).status, "");
  assert.equal(isBookingFiltered(f), true);
  assert.equal(isBookingFiltered(parseBookingFilter({ archived: "1" }, CREATOR_STATUSES)), false);
  assert.equal(bookingClearHref("kol", f), "/commerce?tab=kol&archived=1");
});

test("ngày ↔ cột @db.Date", () => {
  assert.equal(ymdToDate(""), null);
  assert.equal(dateToYmd(ymdToDate("2026-12-31")), "2026-12-31");
});
