// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/calendar-discussion.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CALENDAR_COMMENT_MAX,
  addCalendarCommentSchema,
  blockCommentAccess,
  blockCommentRecipients,
  calendarCommentBodySchema,
  canChangeComment,
  discussionSourceSchema,
  escapeHtml,
  formatCommentTime,
  hasDescription,
  htmlToPlainText,
  isLongDescription,
  isPendingComment,
  plainTextToCommentHtml,
  withAddedComment,
  withEditedComment,
  withReplacedComment,
  withRestoredComment,
  withoutComment,
  type BlockCommentFacts,
  type DiscussionComment,
} from "@/lib/calendar-discussion";

const facts = (over: Partial<BlockCommentFacts> = {}): BlockCommentFacts => ({
  actorId: "me",
  isAdmin: false,
  ownerId: "owner",
  createdById: "owner",
  attendeeIds: ["guest"],
  managesOwner: false,
  inBlockSpace: false,
  ...over,
});

const comment = (id: string, createdAt: string, over: Partial<DiscussionComment> = {}): DiscussionComment => ({
  id,
  format: "text",
  body: id,
  createdAt,
  updatedAt: null,
  author: { id: "a", name: "A", avatarUrl: null },
  ...over,
});

test("blockCommentAccess: người ngoài sự kiện (chỉ cùng space với chủ lịch) không đọc được — sự kiện riêng không lộ", () => {
  assert.deepEqual(blockCommentAccess(facts()), { canRead: false, canWrite: false, canModerate: false });
});

test("blockCommentAccess: chủ lịch đọc / viết / xoá của người khác; người tạo + người tham gia đọc / viết", () => {
  assert.deepEqual(blockCommentAccess(facts({ actorId: "owner" })), { canRead: true, canWrite: true, canModerate: true });
  assert.deepEqual(blockCommentAccess(facts({ actorId: "guest" })), { canRead: true, canWrite: true, canModerate: false });
  assert.deepEqual(blockCommentAccess(facts({ actorId: "maker", createdById: "maker" })), { canRead: true, canWrite: true, canModerate: false });
});

test("blockCommentAccess: Admin xoá được; người xếp lịch hộ + thành viên space của sự kiện đọc / viết", () => {
  assert.deepEqual(blockCommentAccess(facts({ isAdmin: true })), { canRead: true, canWrite: true, canModerate: true });
  assert.equal(blockCommentAccess(facts({ managesOwner: true })).canWrite, true);
  assert.equal(blockCommentAccess(facts({ managesOwner: true })).canModerate, false);
  assert.equal(blockCommentAccess(facts({ inBlockSpace: true })).canRead, true);
});

test("canChangeComment: sửa = chỉ tác giả; xoá = tác giả hoặc người có quyền xoá của người khác", () => {
  const mine = { authorId: "me" };
  const other = { authorId: "x" };
  assert.equal(canChangeComment("edit", mine, { id: "me", canModerate: false }), true);
  assert.equal(canChangeComment("edit", other, { id: "me", canModerate: true }), false);
  assert.equal(canChangeComment("delete", other, { id: "me", canModerate: false }), false);
  assert.equal(canChangeComment("delete", other, { id: "me", canModerate: true }), true);
});

test("blockCommentRecipients: chủ + người tạo + người tham gia, bỏ trùng, bỏ tác giả", () => {
  assert.deepEqual(blockCommentRecipients({ ownerId: "o", createdById: "o", attendeeIds: ["g1", "g2", "o"] }, "g1"), ["o", "g2"]);
  assert.deepEqual(blockCommentRecipients({ ownerId: "o", createdById: "m", attendeeIds: [] }, "o"), ["m"]);
});

test("calendarCommentBodySchema: trim, chặn rỗng và quá dài", () => {
  assert.equal(calendarCommentBodySchema.parse("  hi \n"), "hi");
  assert.equal(calendarCommentBodySchema.safeParse("   ").success, false);
  assert.equal(calendarCommentBodySchema.safeParse("x".repeat(CALENDAR_COMMENT_MAX)).success, true);
  assert.equal(calendarCommentBodySchema.safeParse("x".repeat(CALENDAR_COMMENT_MAX + 1)).success, false);
  assert.equal(calendarCommentBodySchema.safeParse({ toString: () => "x" }).success, false);
});

test("schema: nguồn = khối hoặc việc; đích bình luận chỉ nhận block / item / subtask", () => {
  assert.equal(discussionSourceSchema.safeParse({ blockId: "b1" }).success, true);
  assert.equal(discussionSourceSchema.safeParse({ task: { kind: "subtask", id: "s1" } }).success, true);
  assert.equal(discussionSourceSchema.safeParse({ task: { kind: "bug", id: "s1" } }).success, false);
  assert.equal(discussionSourceSchema.safeParse({ blockId: { not: "" } }).success, false);
  assert.equal(addCalendarCommentSchema.safeParse({ target: { kind: "goal", id: "g" }, body: "x" }).success, false);
  assert.equal(addCalendarCommentSchema.safeParse({ target: { kind: "block", id: "b" }, body: "x" }).success, true);
});

test("plainTextToCommentHtml: escape mọi ký tự HTML, đoạn → <p>, xuống dòng → <br>", () => {
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  assert.equal(plainTextToCommentHtml("Xin chào\ndòng 2\n\n  đoạn 2  "), "<p>Xin chào<br>dòng 2</p><p>đoạn 2</p>");
  assert.equal(plainTextToCommentHtml("<img src=x onerror=alert(1)>"), "<p>&lt;img src=x onerror=alert(1)&gt;</p>");
});

test("hasDescription / htmlToPlainText: thẻ rỗng không tính là có mô tả; ảnh thì có", () => {
  assert.equal(hasDescription(null, "html"), false);
  assert.equal(hasDescription("<p></p><p>&nbsp;</p>", "html"), false);
  assert.equal(hasDescription("<p><img src=\"https://x/y.png\"></p>", "html"), true);
  assert.equal(hasDescription("  \n ", "text"), false);
  assert.equal(hasDescription("ghi chú", "text"), true);
  assert.equal(htmlToPlainText("<p>a</p><p>b<br>c</p>"), "a\nb\nc");
});

test("isLongDescription: dài theo ký tự / số dòng; HTML có ảnh / bảng cũng thu gọn", () => {
  assert.equal(isLongDescription("ngắn", "text"), false);
  assert.equal(isLongDescription("x".repeat(400), "text"), true);
  assert.equal(isLongDescription("1\n2\n3\n4\n5\n6\n7", "text"), true);
  assert.equal(isLongDescription("<p>ngắn</p>", "html"), false);
  assert.equal(isLongDescription("<p>a</p><table><tr><td>1</td></tr></table>", "html"), true);
});

test("danh sách lạc quan: thêm lên đầu, thay bản tạm, gỡ, trả lại đúng vị trí, sửa", () => {
  const older = comment("c1", "2026-10-28T01:00:00.000Z");
  const newer = comment("c2", "2026-10-28T03:00:00.000Z");
  const temp = comment("pending-1", "2026-10-28T05:00:00.000Z");
  assert.equal(isPendingComment(temp), true);
  assert.equal(isPendingComment(older), false);

  const added = withAddedComment([newer, older], temp);
  assert.deepEqual(added.map((c) => c.id), ["pending-1", "c2", "c1"]);
  const saved = comment("c3", "2026-10-28T05:00:01.000Z");
  assert.deepEqual(withReplacedComment(added, "pending-1", saved).map((c) => c.id), ["c3", "c2", "c1"]);
  // Bản tạm đã mất (vd đổi popup) → vẫn thêm bản đã lưu, không trùng.
  assert.deepEqual(withReplacedComment([saved, newer], "pending-9", saved).map((c) => c.id), ["c3", "c2"]);

  // Sửa: bản server cùng id thay đúng chỗ, không mất dòng.
  const savedEdit = { ...newer, body: "đã sửa" };
  assert.deepEqual(withReplacedComment([newer, older], "c2", savedEdit), [savedEdit, older]);

  assert.deepEqual(withoutComment(added, "c2").map((c) => c.id), ["pending-1", "c1"]);
  assert.deepEqual(withRestoredComment([temp, older], newer).map((c) => c.id), ["pending-1", "c2", "c1"]);
  assert.deepEqual(withRestoredComment([newer], older).map((c) => c.id), ["c2", "c1"]);

  const edited = withEditedComment([newer, older], "c1", "mới", "2026-10-28T06:00:00.000Z");
  assert.equal(edited[1].body, "mới");
  assert.equal(edited[0], newer);
  assert.equal(older.body, "c1", "không sửa object cũ");
});

test("formatCommentTime: giờ VN, đánh dấu đã sửa", () => {
  const base = comment("c", "2026-10-28T02:05:00.000Z");
  assert.equal(formatCommentTime(base), "09:05 · 28/10/2026");
  assert.equal(formatCommentTime({ ...base, updatedAt: base.createdAt }), "09:05 · 28/10/2026");
  assert.equal(formatCommentTime({ ...base, updatedAt: "2026-10-28T02:05:00.400Z" }), "09:05 · 28/10/2026 · đã sửa");
  assert.equal(formatCommentTime({ ...base, updatedAt: "2026-10-28T03:00:00.000Z" }), "09:05 · 28/10/2026 · đã sửa");
});
