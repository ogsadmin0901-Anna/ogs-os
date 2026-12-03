import { test } from "node:test";
import assert from "node:assert/strict";
import { addressOf, isBriefDue, OWNER_TITLE, parseBriefRecipients, vnClock } from "./schedule";

test("parseBriefRecipients: chủ luôn có, đứng đầu, gọi 'anh Thắng đẹp trai'; người khác kèm cách gọi", () => {
  assert.deepEqual(parseBriefRecipients("binh.lt=anh Bình, thangdang", "thangdang"), [
    { username: "thangdang", title: OWNER_TITLE, isOwner: true },
    { username: "binh.lt", title: "anh Bình", isOwner: false },
  ]);
  assert.deepEqual(parseBriefRecipients(undefined, "thangdang"), [{ username: "thangdang", title: OWNER_TITLE, isOwner: true }]);
});

test("parseBriefRecipients: không ghi cách gọi → 'anh/chị' + username; bỏ trùng, bỏ ô trống", () => {
  assert.deepEqual(parseBriefRecipients(" ,lan,lan= chị Lan ,", "thangdang"), [
    { username: "thangdang", title: OWNER_TITLE, isOwner: true },
    { username: "lan", title: "anh/chị lan", isOwner: false },
  ]);
});

test("vnClock: giờ Việt Nam", () => {
  assert.deepEqual(vnClock(new Date("2026-11-05T01:05:00Z")), { day: "2026-11-05", weekday: 4, hhmm: "08:05" });
  assert.deepEqual(vnClock(new Date("2026-11-08T17:30:00Z")), { day: "2026-11-09", weekday: 1, hhmm: "00:30" });
});

test("isBriefDue: thứ 2–6 từ 8:00, mỗi người 1 lần / ngày; mở máy trễ (kể cả buổi tối) vẫn gửi 1 lần", () => {
  const thu5 = (hhmm: string) => ({ day: "2026-11-05", weekday: 4, hhmm });
  assert.equal(isBriefDue(thu5("07:59"), "08:00", undefined), false);
  assert.equal(isBriefDue(thu5("08:00"), "08:00", undefined), true);
  assert.equal(isBriefDue(thu5("21:40"), "08:00", "2026-11-04"), true);
  assert.equal(isBriefDue(thu5("21:40"), "08:00", "2026-11-05"), false);
  assert.equal(isBriefDue({ day: "2026-11-07", weekday: 6, hhmm: "09:00" }, "08:00", undefined), false);
  assert.equal(isBriefDue({ day: "2026-11-08", weekday: 0, hhmm: "09:00" }, "08:00", undefined), false);
});

test("addressOf: chủ → anh Thắng đẹp trai; đã khai cách gọi → theo đó; còn lại → anh/chị + tên (không đoán giới tính)", () => {
  const known = [{ username: "binh.lt", title: "anh Bình" }, { username: "lan", title: "" }];
  assert.equal(addressOf("thangdang", "Đặng Trần Thắng", "thangdang", known), OWNER_TITLE);
  assert.equal(addressOf("binh.lt", "Lê Thanh Bình", "thangdang", known), "anh Bình");
  assert.equal(addressOf("lan", "Nguyễn Lan", "thangdang", known), "anh/chị Nguyễn Lan");
  assert.equal(addressOf("x", null, "thangdang", known), "anh/chị x");
});
