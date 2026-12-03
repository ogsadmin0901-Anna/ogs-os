// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/components/spaces/intake/intake-optimistic.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { IntakeDecision } from "@/lib/intake";
import { applyIntakeOp, draftIntakeItem, type IntakeOp } from "./intake-optimistic";
import type { IntakeItem, IntakeLists } from "./types";

const STORY = { id: "t-story", name: "Story", icon: "📖", color: "#22c55e" };
const LAN = { id: "u-lan", name: "Lan" };
const AT = new Date("2026-10-21T08:00:00Z");

function item(id: string, intake: IntakeItem["intake"], backlogOrder: number): IntakeItem {
  const base = draftIntakeItem({ id, title: id, spaceId: "s1", type: STORY, epic: null, product: null, reporter: LAN, taskNumber: 1 });
  return { ...base, intake, backlogOrder };
}

function lists(): IntakeLists {
  const proposed = [item("p1", "PROPOSED", 1), item("p2", "PROPOSED", 2)];
  const next = [item("n1", "NEXT", 5)];
  const later = [item("l1", "LATER", 7), item("l2", "LATER", 8)];
  return {
    proposed, next, later, acceptedRecent: [], declined: [],
    counts: { proposed: 2, next: 1, later: 2, acceptedRecent: 0, declined: 0 },
  };
}

const decide = (decision: IntakeDecision, ids: string[]): IntakeOp =>
  ({ key: 1, done: false, kind: "decide", decision, ids, note: null, actor: LAN, at: AT });
const idsOf = (rows: IntakeItem[]) => rows.map((row) => row.id);

test("Tiếp theo: xuống CUỐI mục Tiếp theo, ghi người quyết định; đếm 2 mục đổi theo", () => {
  const out = applyIntakeOp(lists(), decide("PLAN_NEXT", ["p1"]));
  assert.deepEqual(idsOf(out.proposed), ["p2"]);
  assert.deepEqual(idsOf(out.next), ["n1", "p1"]);
  assert.equal(out.next[1].intake, "NEXT");
  assert.equal(out.next[1].intakeDecidedBy?.id, LAN.id);
  assert.deepEqual([out.counts.proposed, out.counts.next], [1, 2]);
});

test("Làm ngay hàng loạt từ 2 mục (Cần quyết định + Để sau) cùng lúc", () => {
  const out = applyIntakeOp(lists(), decide("ACCEPT", ["p2", "l1"]));
  assert.deepEqual(idsOf(out.proposed), ["p1"]);
  assert.deepEqual(idsOf(out.later), ["l2"]);
  assert.deepEqual(idsOf(out.acceptedRecent), ["p2", "l1"]);
  assert.deepEqual([out.counts.proposed, out.counts.later, out.counts.acceptedRecent], [1, 1, 2]);
});

test("Về Cần quyết định: lên ĐẦU, xoá dấu quyết định; áp lại (server đã phản ánh) không đổi gì", () => {
  const once = applyIntakeOp(lists(), decide("UNPLAN", ["l2"]));
  assert.deepEqual(idsOf(once.proposed), ["l2", "p1", "p2"]);
  assert.equal(once.proposed[0].intakeDecidedAt, null);
  assert.equal(applyIntakeOp(once, decide("UNPLAN", ["l2"])), once);
});

test("xếp hạng trong mục Để sau chỉ đổi mục đó", () => {
  const base = lists();
  const out = applyIntakeOp(base, { key: 2, done: false, kind: "rank", section: "later", ids: ["l2", "l1"] });
  assert.deepEqual(idsOf(out.later), ["l2", "l1"]);
  assert.equal(out.proposed, base.proposed);
  assert.equal(out.next, base.next);
});
