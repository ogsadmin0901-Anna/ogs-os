// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/crm/lead-phase.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { milestonePatch, type LeadMilestones } from "@/lib/crm/lead-phase";

const t0 = new Date("2026-10-01T03:00:00Z");
const now = new Date("2026-10-22T03:00:00Z");
const empty: LeadMilestones = { qualifiedAt: null, wonAt: null, lostAt: null };

test("Lead → Qualified ghi qualifiedAt", () => {
  assert.deepEqual(milestonePatch(empty, "QUALIFIED", now), { qualifiedAt: now });
});

test("Lead → Won ghi cả qualifiedAt và wonAt", () => {
  assert.deepEqual(milestonePatch(empty, "WON", now), { qualifiedAt: now, wonAt: now });
});

test("Qualified → Won giữ qualifiedAt cũ", () => {
  assert.deepEqual(milestonePatch({ ...empty, qualifiedAt: t0 }, "WON", now), { wonAt: now });
});

test("Won → Won (đổi giữa 2 stage Won) không đổi gì", () => {
  assert.deepEqual(milestonePatch({ qualifiedAt: t0, wonAt: t0, lostAt: null }, "WON", now), {});
});

test("Won → Lost: ghi lostAt, xoá wonAt, giữ qualifiedAt", () => {
  assert.deepEqual(milestonePatch({ qualifiedAt: t0, wonAt: t0, lostAt: null }, "LOST", now), { wonAt: null, lostAt: now });
});

test("Won kéo lùi về Qualified: xoá wonAt (Q3)", () => {
  assert.deepEqual(milestonePatch({ qualifiedAt: t0, wonAt: t0, lostAt: null }, "QUALIFIED", now), { wonAt: null });
});

test("Lost mở lại về Lead: xoá lostAt, giữ qualifiedAt", () => {
  assert.deepEqual(milestonePatch({ qualifiedAt: t0, wonAt: null, lostAt: t0 }, "LEAD", now), { lostAt: null });
});

test("Lost → Lost giữ lostAt cũ", () => {
  assert.deepEqual(milestonePatch({ ...empty, lostAt: t0 }, "LOST", now), {});
});

test("Bỏ stage (null) coi như Lead", () => {
  assert.deepEqual(milestonePatch({ qualifiedAt: null, wonAt: t0, lostAt: null }, null, now), { wonAt: null });
});
