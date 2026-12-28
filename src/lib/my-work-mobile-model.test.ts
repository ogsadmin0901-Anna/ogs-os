import { test } from "node:test";
import assert from "node:assert/strict";
import type { MyWorkItemEntry } from "@/lib/my-work-types";
import { compareMobileEntries, dueBucket } from "./my-work-mobile-model";

const TODAY = "2026-12-26";

let seq = 0;
function entry(over: Partial<MyWorkItemEntry> = {}): MyWorkItemEntry {
  seq += 1;
  return {
    kind: "item",
    id: `w${seq}`,
    key: `OGS-${seq}`,
    title: `Việc ${seq}`,
    status: "TODO",
    priority: "MEDIUM",
    type: null,
    space: { id: "s1", key: "OGS", name: "OGS" },
    sprint: null,
    epic: null,
    project: null,
    customer: null,
    assignee: null,
    workspace: "client",
    closedAt: null,
    deadline: null,
    deadlineTime: null,
    deadlineFromParent: false,
    checklist: { done: 0, total: 0 },
    estimate: null,
    spentMinutes: 0,
    upcomingMinutes: 0,
    remainingMinutes: null,
    overrunMinutes: 0,
    nextBlock: null,
    workItemId: `w${seq}`,
    ...over,
  };
}

test("thứ tự: sắp tới hạn gần trước · cùng ngày có giờ trước, giờ sớm trước, rồi ưu tiên cao trước", () => {
  const a = entry({ title: "A", deadline: "2026-12-28" });
  const b = entry({ title: "B", deadline: "2026-12-27" });
  const c = entry({ title: "C", deadline: TODAY, deadlineTime: "15:00" });
  const d = entry({ title: "D", deadline: TODAY, deadlineTime: "09:00" });
  const e = entry({ title: "E", deadline: TODAY, priority: "CRITICAL" });
  const f = entry({ title: "F", deadline: TODAY, priority: "LOW" });
  const sorted = [a, b, c, d, e, f].sort((x, y) => compareMobileEntries(x, y, TODAY));
  assert.deepEqual(sorted.map((x) => x.title), ["D", "C", "E", "F", "B", "A"]);
  assert.equal(dueBucket(entry({ deadline: "2026-12-01" }), TODAY), 0);
  assert.equal(dueBucket(entry(), TODAY), 3);
});
