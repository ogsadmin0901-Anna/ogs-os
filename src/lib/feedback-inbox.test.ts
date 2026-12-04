import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_FEEDBACK_PROJECT_ID, INBOX_FEEDBACK_TYPE, projectShowsFeedbackBoard, resolveFeedbackProjectId } from "./feedback-inbox";

test("resolveFeedbackProjectId: env trống / khoảng trắng → id mặc định; có → id đó (cắt khoảng trắng)", () => {
  assert.equal(DEFAULT_FEEDBACK_PROJECT_ID, "helpybhotu7fktr5zy6c3hdh");
  assert.equal(resolveFeedbackProjectId(undefined), DEFAULT_FEEDBACK_PROJECT_ID);
  assert.equal(resolveFeedbackProjectId(null), DEFAULT_FEEDBACK_PROJECT_ID);
  assert.equal(resolveFeedbackProjectId("  "), DEFAULT_FEEDBACK_PROJECT_ID);
  assert.equal(resolveFeedbackProjectId(" abc123 "), "abc123");
});

test("phản hồi từ nút góc luôn là User Story", () => {
  assert.equal(INBOX_FEEDBACK_TYPE, "US");
});

test("projectShowsFeedbackBoard: space có bảng → mọi dự án; space khác → chỉ đúng dự án nhận phản hồi", () => {
  const inbox = { projectId: "p1", space: { id: "s1", key: "OGS", name: "Ogs OS" } };
  assert.equal(projectShowsFeedbackBoard({ spaceId: "s9", projectId: "p9", boardSpace: true }, null), true);
  assert.equal(projectShowsFeedbackBoard({ spaceId: "s1", projectId: "p1", boardSpace: false }, inbox), true);
  assert.equal(projectShowsFeedbackBoard({ spaceId: "s1", projectId: "p2", boardSpace: false }, inbox), false);
  // Dự án đúng id nhưng mở dưới space khác (URL sai) → không.
  assert.equal(projectShowsFeedbackBoard({ spaceId: "s2", projectId: "p1", boardSpace: false }, inbox), false);
  // Chưa cấu hình được (dự án không tồn tại) → giữ tab Discovery cũ.
  assert.equal(projectShowsFeedbackBoard({ spaceId: "s1", projectId: "p1", boardSpace: false }, null), false);
});
