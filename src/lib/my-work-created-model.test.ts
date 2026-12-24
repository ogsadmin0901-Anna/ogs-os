import { test } from "node:test";
import assert from "node:assert/strict";
import { isCreatedForOthers, mineWhere, scopePeopleWhere } from "./my-work-created-model";
import { entryTags } from "./my-work-space-model";

// OGS-239 (thay luật OGS-235) — luật "Của tôi" dùng chung cho Việc của tôi, Lịch, số đếm, chấm lịch nhỏ, GET /api/v1/tasks?scope=mine:
// Người làm là tôi HOẶC Người tạo là tôi, mọi trạng thái.

/** Khớp điều kiện Prisma đơn giản (assigneeId / reporterId: bằng, in, OR) trên 1 dòng — đủ để kiểm luật người. */
function matches(where: Record<string, unknown>, row: { assigneeId: string | null; reporterId: string | null }): boolean {
  if ("OR" in where) return (where.OR as Record<string, unknown>[]).some((w) => matches(w, row));
  return Object.entries(where).every(([key, cond]) => {
    const value = row[key as "assigneeId" | "reporterId"];
    if (cond && typeof cond === "object" && "in" in cond) return (cond.in as string[]).includes(value ?? "");
    return value === cond;
  });
}

test("OGS-239: Của tôi = Người làm là tôi HOẶC Người tạo là tôi, không lọc trạng thái", () => {
  const where = scopePeopleWhere("mine", "A", ["A"]);
  assert.deepEqual(where, { OR: [{ assigneeId: "A" }, { reporterId: "A" }] });
  assert.deepEqual(where, mineWhere("A"));
  // Không có điều kiện trạng thái → việc mình tạo đã Hoàn thành / Đã huỷ vẫn tính.
  assert.equal(JSON.stringify(where).includes("status"), false);
});

test("OGS-239 AC1: A tạo việc X giao B (đã Hoàn thành) → có trong Của tôi của A; AC2: A là người làm Y → có", () => {
  const mine = scopePeopleWhere("mine", "A", ["A"]);
  assert.equal(matches(mine, { assigneeId: "B", reporterId: "A" }), true); // X
  assert.equal(matches(mine, { assigneeId: "A", reporterId: "C" }), true); // Y
  assert.equal(matches(mine, { assigneeId: "A", reporterId: "A" }), true); // vừa làm vừa tạo — 1 dòng (1 bản ghi)
  assert.equal(matches(mine, { assigneeId: "B", reporterId: "C" }), false);
  assert.equal(matches(mine, { assigneeId: null, reporterId: null }), false);
});

test("Team / Toàn công ty giữ luật người được giao trong phạm vi", () => {
  assert.deepEqual(scopePeopleWhere("team", "A", ["a", "b"]), { assigneeId: { in: ["a", "b"] } });
  assert.deepEqual(scopePeopleWhere("company", "A", "all"), {});
  assert.equal(matches(scopePeopleWhere("team", "A", ["a", "b"]), { assigneeId: "c", reporterId: "a" }), false);
});

test("AC4: nhãn Mình tạo chỉ khi mình tạo + Người làm là người khác, ở phạm vi Của tôi", () => {
  assert.equal(isCreatedForOthers("mine", "sang", { reporterId: "sang", assigneeId: "an.thien" }), true);
  assert.equal(isCreatedForOthers("mine", "sang", { reporterId: "sang", assigneeId: "sang" }), false);
  assert.equal(isCreatedForOthers("mine", "sang", { reporterId: "sang", assigneeId: null }), false);
  assert.equal(isCreatedForOthers("mine", "sang", { reporterId: "an.thien", assigneeId: "sang" }), false);
  assert.equal(isCreatedForOthers("team", "sang", { reporterId: "sang", assigneeId: "an.thien" }), false);
});

test("AC4: dòng việc có nhãn Mình tạo, đứng sau Riêng tư, trước Quá hạn", () => {
  const tags = entryTags(
    { workspace: "business", customer: null, status: "TODO", priority: "LOW", isPrivate: true, createdByMe: true },
    { isAgent: false, overdue: true },
  );
  assert.deepEqual(tags.map((t) => t.kind), ["private", "created", "overdue"]);
  const plain = entryTags({ workspace: "business", customer: null, status: "TODO", priority: "LOW" }, { isAgent: false, overdue: false });
  assert.equal(plain.some((t) => t.kind === "created"), false);
});
