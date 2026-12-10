// node:test — chạy: npx tsx --test src/lib/review-accounts.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  REVIEW_USERNAMES,
  canShareConversation,
  canUsePublicChannels,
  isReviewOnlySpace,
  reviewSpacesLast,
  isReviewUsername,
  visibleChannelsWhere,
} from "@/lib/review-accounts";
import { SYSTEM_USERNAMES, chatPeopleWhere, humanUserWhere } from "@/lib/system-users";

test("nhận ra tài khoản duyệt app (không phân biệt hoa thường)", () => {
  assert.equal(isReviewUsername("appreview"), true);
  assert.equal(isReviewUsername("AppReview.Team"), true);
  assert.equal(isReviewUsername("thang"), false);
  assert.equal(isReviewUsername(null), false);
  assert.equal(isReviewUsername(""), false);
});

test("nhân viên không thấy tài khoản duyệt app ở ô chọn người / nhân sự / chat", () => {
  for (const name of REVIEW_USERNAMES) {
    assert.ok(SYSTEM_USERNAMES.includes(name));
    assert.ok(humanUserWhere().username.notIn.includes(name));
    assert.ok(chatPeopleWhere().username.notIn.includes(name));
  }
  assert.ok(SYSTEM_USERNAMES.includes("admin"));
});

test("tài khoản duyệt app chỉ thấy kênh mình tham gia, người thường thấy thêm kênh công khai", () => {
  assert.deepEqual(visibleChannelsWhere("u1", true), { OR: [{ members: { some: { userId: "u1" } } }] });
  assert.deepEqual(visibleChannelsWhere("u1", false), {
    OR: [{ type: "PUBLIC", projectId: null }, { members: { some: { userId: "u1" } } }],
  });
});

test("kênh công khai: tài khoản duyệt app không đọc / tự vào / tạo được", () => {
  assert.equal(canUsePublicChannels(true), false);
  assert.equal(canUsePublicChannels(false), true);
});

test("nhắn riêng / thêm vào kênh chỉ giữa 2 người cùng loại", () => {
  assert.equal(canShareConversation(false, false), true);
  assert.equal(canShareConversation(true, true), true);
  assert.equal(canShareConversation(true, false), false);
  assert.equal(canShareConversation(false, true), false);
});

test("space chỉ có tài khoản duyệt app là thành viên = space demo (không cho xoá)", () => {
  assert.equal(isReviewOnlySpace(["appreview.team", "appreview"]), true);
  assert.equal(isReviewOnlySpace(["AppReview"]), true);
  assert.equal(isReviewOnlySpace(["appreview", "thang"]), false);
  assert.equal(isReviewOnlySpace(["thang"]), false);
  assert.equal(isReviewOnlySpace([]), false);
});

test("space demo luôn nằm cuối danh sách space (Admin không thấy ở đầu), thứ tự còn lại giữ nguyên", () => {
  const space = (id: string, ...usernames: string[]) => ({ id, members: usernames.map((username) => ({ user: { username } })) });
  const sorted = reviewSpacesLast([space("demo", "appreview", "appreview.team"), space("a", "thang"), space("b", "dung", "appreview"), space("empty")]);
  assert.deepEqual(sorted.map((s) => s.id), ["a", "b", "empty", "demo"]);
});
