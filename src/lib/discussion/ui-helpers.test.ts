import { test } from "node:test";
import assert from "node:assert/strict";
import {
  acceptanceFromText,
  acceptanceToText,
  checkStoryDraft,
  decideToast,
  draftFromStory,
  formatDiscussionDate,
  pendingStoryIds,
  storyPatch,
} from "./ui-helpers";
import type { DiscussionStoryView } from "./types";

const base = { title: "Xuất bảng điểm", story: "Là trọng tài muốn xuất bảng điểm để gửi CLB", acceptance: ["Có nút Xuất", "File PDF"], priority: "HIGH" as const };

function view(id: string, position: number, status: DiscussionStoryView["status"]): DiscussionStoryView {
  return { ...base, id, position, status, discovery: null, decidedBy: null, decidedAt: null };
}

test("formatDiscussionDate dùng giờ Việt Nam, chuỗi hỏng → rỗng", () => {
  assert.equal(formatDiscussionDate("2026-11-22T18:30:00.000Z"), "23/11/2026");
  assert.equal(formatDiscussionDate("không phải ngày"), "");
});

test("acceptanceFromText bỏ dòng trống và dấu đầu dòng", () => {
  assert.deepEqual(acceptanceFromText("- Có nút Xuất\n\n• File PDF \n* Gửi mail\nbình thường"), ["Có nút Xuất", "File PDF", "Gửi mail", "bình thường"]);
  assert.deepEqual(acceptanceFromText("  \n"), []);
  assert.equal(acceptanceToText(["a", "b"]), "a\nb");
});

test("checkStoryDraft kiểm tiêu đề, nội dung, số tiêu chí", () => {
  const ok = checkStoryDraft({ ...draftFromStory(base), title: "  Xuất PDF  " });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.value.title, "Xuất PDF");
  assert.deepEqual(checkStoryDraft({ ...draftFromStory(base), title: " " }), { ok: false, error: "Cần có tiêu đề" });
  assert.equal(checkStoryDraft({ ...draftFromStory(base), story: "x".repeat(1001) }).ok, false);
  assert.equal(checkStoryDraft({ ...draftFromStory(base), acceptanceText: "" }).ok, false);
  assert.equal(checkStoryDraft({ ...draftFromStory(base), acceptanceText: "1\n2\n3\n4\n5\n6\n7" }).ok, false);
  assert.equal(checkStoryDraft({ ...draftFromStory(base), acceptanceText: "y".repeat(301) }).ok, false);
});

test("storyPatch chỉ gồm trường đã đổi", () => {
  assert.equal(storyPatch(base, { ...base }), null);
  assert.deepEqual(storyPatch(base, { ...base, priority: "LOW", acceptance: ["Có nút Xuất"] }), { priority: "LOW", acceptance: ["Có nút Xuất"] });
});

test("pendingStoryIds theo thứ tự đọc, chỉ mục chờ", () => {
  assert.deepEqual(pendingStoryIds([view("c", 3, "PENDING"), view("a", 1, "PENDING"), view("b", 2, "ADDED")]), ["a", "c"]);
});

test("decideToast ghép số đã đưa / bỏ + lý do bỏ qua", () => {
  const t = decideToast({
    added: [{ storyId: "a", position: 1, label: "EXC-1", href: "/x" }, { storyId: "b", position: 3, label: "EXC-2", href: "/y" }],
    dropped: [{ storyId: "c", position: 2 }],
    skipped: [{ storyId: "d", position: 4, reason: "đã duyệt trước đó" }, { storyId: "e", position: null, reason: "không tìm thấy" }],
    pendingLeft: 1,
  });
  assert.equal(t.message, "Đã đưa 2 mục vào Discovery · Đã bỏ 1 mục");
  assert.equal(t.description, "Bỏ qua — Mục 4: đã duyệt trước đó; không tìm thấy. Còn 1 mục chờ duyệt");
  assert.deepEqual(decideToast({ added: [], dropped: [], skipped: [], pendingLeft: 0 }), { message: "Không có mục nào được duyệt", description: null });
});
