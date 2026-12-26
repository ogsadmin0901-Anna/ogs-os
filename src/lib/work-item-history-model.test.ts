import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { historyDisplayValue, historyFieldKey, historyValueKind } from "./work-item-history-model";

const ROOT = join(__dirname, "..", "..");
const messages = (lang: "vi" | "en") =>
  JSON.parse(readFileSync(join(ROOT, "messages", `${lang}.json`), "utf8")).components.spaces.workItemHistory as { field: Record<string, string> };

// Trường lịch sử mà bản sửa việc ghi (src/actions/work-items.ts → TRACKED_FIELDS) + vài trường ghi riêng hay gặp.
const COMMON_FIELDS = [
  "status", "priority", "assigneeId", "reporterId", "managerId", "parentId", "sprintId", "estimate", "deadline", "deliveryDate", "points",
  "title", "stageId", "description", "deadlineAt", "atRisk", "riskNote", "intake", "aiState", "planState", "viaClaude", "goal", "epic", "parent",
];

test("OGS-279: tên trường lịch sử hay gặp đều có chữ VI + EN, không hiện tên cột dữ liệu", () => {
  for (const lang of ["vi", "en"] as const) {
    const m = messages(lang);
    for (const field of COMMON_FIELDS) {
      const key = historyFieldKey(field);
      assert.ok(key, `${field} chưa có khoá chữ`);
      const label = m.field[key.replace(/^field\./, "")];
      assert.ok(label && label.trim(), `${lang}: thiếu chữ cho ${field} (${key})`);
      assert.notEqual(label, field);
    }
  }
  assert.equal(messages("vi").field.assignee, "Người làm");
  assert.equal(messages("vi").field.description, "Mô tả");
});

test("trường lạ → null (màn hình hiện nguyên tên đã lưu); không dính khoá của Object.prototype", () => {
  assert.equal(historyFieldKey("someCustomField"), null);
  assert.equal(historyFieldKey("toString"), null);
  assert.equal(historyFieldKey("constructor"), null);
});

test("giá trị: trạng thái / độ ưu tiên / người / nhóm việc tra sang chữ, không tra được thì giữ nguyên", () => {
  const lookup = {
    status: (v: string) => (v === "IN_PROGRESS" ? "Đang làm" : null),
    priority: (v: string) => (v === "HIGH" ? "Cao" : null),
    person: (id: string) => (id === "u1" ? "An" : null),
    epic: (id: string) => (id === "e1" ? "Nhóm A" : null),
  };
  assert.equal(historyDisplayValue("status", "IN_PROGRESS", lookup), "Đang làm");
  assert.equal(historyDisplayValue("priority", "HIGH", lookup), "Cao");
  assert.equal(historyDisplayValue("assigneeId", "u1", lookup), "An");
  assert.equal(historyDisplayValue("reporterId", "u9", lookup), "u9");
  assert.equal(historyDisplayValue("parentId", "e1", lookup), "Nhóm A");
  assert.equal(historyDisplayValue("title", "IN_PROGRESS", lookup), "IN_PROGRESS");
  assert.equal(historyValueKind("managerId"), "person");
  assert.equal(historyValueKind("estimate"), "plain");
});
