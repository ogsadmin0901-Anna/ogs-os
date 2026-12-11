// node:test — chạy: npx tsx --test src/lib/timeline-epic-list-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { epicDateRangeText, NO_DATE, timelineEpicListRows } from "@/lib/timeline-epic-list-model";

test("OGS-116 — dòng epic: % xong theo việc con (Hủy không tính), ngày bắt đầu – kết thúc, giữ thứ tự", () => {
  const rows = timelineEpicListRows([
    {
      id: "e1",
      title: "Ra mắt",
      status: "IN_PROGRESS",
      startDate: new Date(2026, 10, 23),
      endDate: "2026-12-05T00:00:00",
      children: [{ status: "DONE" }, { status: "TODO" }, { status: "CANCELLED" }, { status: "DONE" }],
    },
    { id: "e2", title: "Chưa có việc", status: "TODO", startDate: null, endDate: null, children: [] },
  ]);
  assert.deepEqual(rows.map((r) => r.id), ["e1", "e2"]);
  assert.equal(rows[0].pct, 67);
  assert.equal(rows[0].dateText, "23/11/2026 – 5/12/2026");
  assert.equal(rows[1].pct, 0);
  assert.equal(rows[1].dateText, NO_DATE);
});

test("OGS-116 — epic thiếu 1 đầu ngày → '—' ở đầu đó; ngày hỏng coi như chưa có", () => {
  assert.equal(epicDateRangeText(null, new Date(2026, 0, 9)), "— – 9/1/2026");
  assert.equal(epicDateRangeText(new Date(2026, 0, 9), undefined), "9/1/2026 – —");
  assert.equal(epicDateRangeText("abc", null), NO_DATE);
});
