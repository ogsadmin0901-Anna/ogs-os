import { test } from "node:test";
import assert from "node:assert/strict";
import {
  feedbackWorkItemTitle,
  firstSentence,
  isFeedbackTitleTooShort,
  parseApproveOptions,
  pickAgentDev,
  pickFeedbackWorkType,
} from "./feedback-approve-model";

const EPIC = { id: "e", name: "Epic" };
const STORY = { id: "s", name: "Story" };
const TASK = { id: "t", name: "Task" };
const BUG = { id: "b", name: "Bug" };

test("AC1 — space OGS: góp ý thường ra Task, góp ý lỗi ra Bug (không có Bug thì Task)", () => {
  assert.equal(pickFeedbackWorkType([EPIC, STORY, TASK, BUG], "US", true)?.id, "t");
  assert.equal(pickFeedbackWorkType([EPIC, STORY, TASK, BUG], "IDEA", true)?.id, "t");
  assert.equal(pickFeedbackWorkType([EPIC, STORY, TASK, BUG], "BUG", true)?.id, "b");
  assert.equal(pickFeedbackWorkType([EPIC, STORY, TASK], "BUG", true)?.id, "t");
  // Không có Task → Story.
  assert.equal(pickFeedbackWorkType([EPIC, STORY], "US", true)?.id, "s");
  assert.equal(pickFeedbackWorkType([EPIC, STORY], "BUG", true)?.id, "s");
});

test("space khác giữ cách cũ: User Story → Story", () => {
  assert.equal(pickFeedbackWorkType([EPIC, STORY, TASK], "US", false)?.id, "s");
  assert.equal(pickFeedbackWorkType([EPIC, TASK], "US", false)?.id, "t");
  assert.equal(pickFeedbackWorkType([EPIC, STORY, TASK], "IDEA", false)?.id, "t");
  assert.equal(pickFeedbackWorkType([EPIC, STORY, TASK, BUG], "BUG", false)?.id, "b");
});

test("tên loại so khớp không phân biệt hoa thường / khoảng trắng; User Story = Story", () => {
  assert.equal(pickFeedbackWorkType([EPIC, { id: "x", name: " task " }], "US", true)?.id, "x");
  assert.equal(pickFeedbackWorkType([EPIC, { id: "u", name: "User Story" }], "US", true)?.id, "u");
  assert.equal(pickFeedbackWorkType([{ id: "B", name: "BUG" }, TASK], "BUG", true)?.id, "B");
});

test("AC5 — không bao giờ ra Epic: không có Task lẫn Story → null", () => {
  assert.equal(pickFeedbackWorkType([EPIC], "US", true), null);
  assert.equal(pickFeedbackWorkType([EPIC, { id: "sub", name: "Subtask" }], "IDEA", false), null);
  assert.equal(pickFeedbackWorkType([{ id: "E", name: "EPIC " }], "BUG", false), null);
  assert.equal(pickFeedbackWorkType([], "US", true), null);
});

test("tiêu đề quá ngắn: dưới 10 ký tự hoặc 1 từ", () => {
  assert.equal(isFeedbackTitleTooShort("lỗi"), true);
  assert.equal(isFeedbackTitleTooShort("  lỗi  "), true);
  assert.equal(isFeedbackTitleTooShort("Không-lưu-được-gì-cả"), true, "1 từ dài vẫn là quá ngắn");
  assert.equal(isFeedbackTitleTooShort("lỗi trang"), true, "9 ký tự");
  assert.equal(isFeedbackTitleTooShort("Lỗi trang chủ"), false);
});

test("câu đầu của nội dung", () => {
  assert.equal(firstSentence("Bấm Lưu không được. Hiện lỗi 500."), "Bấm Lưu không được");
  assert.equal(firstSentence("\n\n  Trang trắng   xoá!  Sau đó…"), "Trang trắng xoá!");
  assert.equal(firstSentence("Sao không lưu? Gấp"), "Sao không lưu?");
  assert.equal(firstSentence("Bản v1.2 lỗi giá 1.000 đ khi tạo đơn"), "Bản v1.2 lỗi giá 1.000 đ khi tạo đơn");
  assert.equal(firstSentence("Dòng đầu\nDòng hai"), "Dòng đầu");
  assert.equal(firstSentence("..."), "...");
  assert.equal(firstSentence(""), "");
  assert.equal(firstSentence(null), "");
});

test("AC2 — tiêu đề \"lỗi\" → tên việc là câu đầu của nội dung, tối đa 200 ký tự", () => {
  assert.equal(feedbackWorkItemTitle("lỗi", "Không gán được Agent Dev ở trang góp ý. Ảnh kèm."), "Không gán được Agent Dev ở trang góp ý");
  const long = "a ".repeat(300).trim();
  const title = feedbackWorkItemTitle("lỗi", long);
  assert.equal([...title].length <= 200, true);
  assert.equal(title.startsWith("a a"), true);
  // Nội dung rỗng → giữ tiêu đề.
  assert.equal(feedbackWorkItemTitle("lỗi", ""), "lỗi");
  assert.equal(feedbackWorkItemTitle("lỗi", "   "), "lỗi");
  assert.equal(feedbackWorkItemTitle(" lỗi ", null), "lỗi");
  // Tiêu đề đủ dài → giữ tiêu đề.
  assert.equal(feedbackWorkItemTitle("Không gán được Agent Dev", "Nội dung khác."), "Không gán được Agent Dev");
});

test("Agent Dev của space: bot vai dev, nhiều bot thì chọn cố định", () => {
  assert.equal(pickAgentDev([{ id: "p", name: "Agent PO", role: "po" }]), null);
  assert.equal(pickAgentDev([]), null);
  const picked = pickAgentDev([
    { id: "t", name: "Agent Tester", role: "tester" },
    { id: "d2", name: "Agent Dev 2", role: "dev" },
    { id: "d1", name: "Agent Dev", role: " DEV " },
  ]);
  assert.equal(picked?.id, "d1");
});

test("tuỳ chọn duyệt từ client: chỉ nhận assignAgentDev === true", () => {
  assert.deepEqual(parseApproveOptions(undefined), { assignAgentDev: false });
  assert.deepEqual(parseApproveOptions({ assignAgentDev: "true" }), { assignAgentDev: false });
  assert.deepEqual(parseApproveOptions([true]), { assignAgentDev: false });
  assert.deepEqual(parseApproveOptions({ assignAgentDev: true }), { assignAgentDev: true });
});
