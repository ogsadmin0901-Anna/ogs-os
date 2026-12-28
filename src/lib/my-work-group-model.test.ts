import { test } from "node:test";
import assert from "node:assert/strict";
import type { Priority, WorkItemStatus } from "@prisma/client";
import {
  blockCounts,
  buildBlocks,
  canGroupBy,
  compareInBlock,
  effectiveGroupBy,
  groupByClient,
  groupByPic,
  spaceBlocks,
  type BlockEntry,
} from "./my-work-group-model";
import { spaceRowsFor } from "./my-work-space-model";

// 19/12/2026 10:00 giờ VN.
const NOW = new Date("2026-12-19T03:00:00.000Z");

type E = BlockEntry & { id: string; workspace?: string | null; area?: string | null };

let seq = 0;
function e(over: Partial<E> = {}): E {
  seq += 1;
  return {
    id: `t${seq}`,
    status: "TODO" as WorkItemStatus,
    deadline: "2026-12-19",
    deadlineTime: null,
    priority: "MEDIUM" as Priority,
    title: `Việc ${seq}`,
    assignee: null,
    customer: null,
    workspace: "ai_os",
    ...over,
  };
}

const ANNA = { id: "uAnna", name: "Anna" };
const TOAN = { id: "uToan", name: "Toàn" };
const TRANG = { id: "uTrang", name: "Trang" };
const SANG = { id: "uSang", name: "Sang" };
const AN_PHAT = { id: "cA", name: "An Phát", code: "CUS001" };
const BIBO = { id: "cB", name: "Bibo", code: "CUS002" };
const ZEN = { id: "cZ", name: "Zen Mart", code: null };

test("Điện thoại: chỉ phạm vi Nhóm / Toàn công ty có Nhóm theo; Của tôi luôn là Khối", () => {
  assert.equal(canGroupBy("mine"), false);
  assert.equal(canGroupBy("team"), true);
  assert.equal(canGroupBy("company"), true);
  assert.equal(effectiveGroupBy("pic", "mine"), "space");
  assert.equal(effectiveGroupBy("client", "team"), "client");
  assert.equal(effectiveGroupBy("pic", "company"), "pic");
});

test("AC2: PIC — mỗi người 1 khối, người xem đầu, rồi tên A–Z, Chưa giao cuối", () => {
  const entries = [
    e({ assignee: TRANG }),
    e({ assignee: null }),
    e({ assignee: TOAN }),
    e({ assignee: ANNA }),
    e({ assignee: SANG }),
    e({ assignee: TRANG }),
  ];
  const blocks = groupByPic(entries, { viewerId: TRANG.id, now: NOW });
  assert.deepEqual(
    blocks.map((b) => [b.key, b.kind, b.name, b.viewer]),
    [
      ["pic:uTrang", "person", "Trang", true],
      ["pic:uAnna", "person", "Anna", false],
      ["pic:uSang", "person", "Sang", false],
      ["pic:uToan", "person", "Toàn", false],
      ["pic:none", "unassigned", null, false],
    ],
  );
  assert.equal(blocks[0].entries.length, 2);
  // Tổng số việc trong các khối = số việc đầu vào (không mất, không trùng).
  assert.equal(blocks.reduce((n, b) => n + b.total, 0), entries.length);
});

test("PIC: người xem không có việc → không có khối của người xem; không có việc chưa giao → không có khối Chưa giao", () => {
  const blocks = groupByPic([e({ assignee: TOAN }), e({ assignee: ANNA })], { viewerId: "uKhac", now: NOW });
  assert.deepEqual(blocks.map((b) => b.key), ["pic:uAnna", "pic:uToan"]);
  assert.deepEqual(groupByPic([], { viewerId: "uKhac", now: NOW }), []);
});

test("AC2: đầu khối — Hoàn thành / tổng và số quá hạn khớp việc trong khối (Đã hủy không quá hạn)", () => {
  const entries = [
    e({ assignee: ANNA, status: "DONE", deadline: "2026-12-10" }),
    e({ assignee: ANNA, status: "IN_PROGRESS", deadline: "2026-12-17" }),
    e({ assignee: ANNA, status: "TODO", deadline: "2026-12-18" }),
    e({ assignee: ANNA, status: "CANCELLED", deadline: "2026-12-01" }),
    e({ assignee: ANNA, status: "TODO", deadline: null }),
    e({ assignee: ANNA, status: "TODO", deadline: "2026-12-19", deadlineTime: "09:00" }),
  ];
  const [block] = groupByPic(entries, { viewerId: null, now: NOW });
  assert.equal(block.total, 6);
  assert.equal(block.done, 1);
  // 17/12, 18/12 và hạn 09:00 hôm nay (đã qua lúc 10:00).
  assert.equal(block.overdue, 3);
  assert.deepEqual(blockCounts(block.entries, NOW), { done: 1, total: 6, overdue: 3 });
});

test("AC3: Brand/Client — mỗi khách 1 khối, tên A–Z, Chưa gắn khách cuối", () => {
  const entries = [e({ customer: ZEN }), e({ customer: null }), e({ customer: AN_PHAT }), e({ customer: BIBO }), e({ customer: AN_PHAT })];
  const blocks = groupByClient(entries, { now: NOW });
  assert.deepEqual(
    blocks.map((b) => [b.key, b.kind, b.name, b.total]),
    [
      ["customer:cA", "customer", "An Phát", 2],
      ["customer:cB", "customer", "Bibo", 1],
      ["customer:cZ", "customer", "Zen Mart", 1],
      ["customer:none", "noCustomer", null, 1],
    ],
  );
  assert.deepEqual(blocks[0].customer, { id: "cA", name: "An Phát", code: "CUS001" });
  assert.deepEqual(blocks[2].customer, { id: "cZ", name: "Zen Mart", code: null });
});

test("Tên A–Z theo tiếng Việt, không phân biệt hoa thường", () => {
  const blocks = groupByClient(
    [e({ customer: { id: "c1", name: "đông á" } }), e({ customer: { id: "c2", name: "Dược Hậu Giang" } }), e({ customer: { id: "c3", name: "anh Minh" } })],
    { now: NOW },
  );
  assert.deepEqual(blocks.map((b) => b.name), ["anh Minh", "Dược Hậu Giang", "đông á"]);
});

test("AC4: trong khối — quá hạn đầu, rồi hạn gần → xa, chưa có hạn cuối", () => {
  const noDue = e({ title: "Không hạn", deadline: null });
  const later = e({ title: "Tuần sau", deadline: "2026-12-26" });
  const today = e({ title: "Hôm nay", deadline: "2026-12-19" });
  const todayEarly = e({ title: "Hôm nay 15h", deadline: "2026-12-19", deadlineTime: "15:00" });
  const overdueOld = e({ title: "Trễ 10/12", deadline: "2026-12-10" });
  const overdueTime = e({ title: "Trễ 09h", deadline: "2026-12-19", deadlineTime: "09:00" });
  // Đã xong hạn cũ: không quá hạn → xếp theo hạn sau các việc quá hạn.
  const doneOld = e({ title: "Xong 05/12", deadline: "2026-12-05", status: "DONE" });
  const [block] = groupByPic([noDue, later, today, todayEarly, overdueOld, overdueTime, doneOld], { viewerId: null, now: NOW });
  assert.deepEqual(
    block.entries.map((x) => x.title),
    ["Trễ 10/12", "Trễ 09h", "Xong 05/12", "Hôm nay 15h", "Hôm nay", "Tuần sau", "Không hạn"],
  );
  const sorted = [noDue, overdueOld].sort(compareInBlock(NOW));
  assert.equal(sorted[0], overdueOld);
});

test("buildBlocks chọn đúng kiểu", () => {
  const entries = [e({ assignee: ANNA, customer: BIBO })];
  assert.equal(buildBlocks(entries, "pic", { viewerId: null, now: NOW })[0].key, "pic:uAnna");
  assert.equal(buildBlocks(entries, "client", { viewerId: null, now: NOW })[0].key, "customer:cB");
});

test("Khối (điện thoại): chia đúng như groupBySpace, xếp trong khối theo luật chung, bỏ khối trống", () => {
  const rows = spaceRowsFor({ ceo: true, finance: false, people: false, commercial: false });
  const overdue = e({ title: "Trễ", deadline: "2026-12-12", workspace: "ai_os" });
  const noDue = e({ title: "Không hạn", deadline: null, workspace: "ai_os" });
  const people = e({ title: "Nhân sự", workspace: "people" });
  const client = e({ title: "Khách", workspace: "client", area: "CLIENTS", customer: AN_PHAT });
  const blocks = spaceBlocks([noDue, people, overdue, client], { rows, selected: null, now: NOW });
  assert.deepEqual(blocks.map((b) => b.key), ["space:client:cA", "space:people", "space:ai_os"]);
  assert.deepEqual(blocks[2].entries.map((x) => x.title), ["Trễ", "Không hạn"]);
  assert.equal(blocks[2].overdue, 1);
  assert.deepEqual(blocks[0].space, { key: "client:cA", workspace: "client" });
  // Lọc đúng 1 Không gian không có việc → không có khối (màn trống chung lo).
  assert.deepEqual(spaceBlocks([people], { rows, selected: "finance_legal", now: NOW }), []);
});

test("OGS-318: Brand / Dự án — tên A–Z, khối chưa gắn cuối", () => {
  const B1 = { id: "b1", name: "Zeta" };
  const B2 = { id: "b2", name: "Alpha" };
  const entries = [e({ brand: B1 }), e({ brand: null }), e({ brand: B2 }), e({ brand: B1, status: "DONE" as WorkItemStatus })];
  const blocks = buildBlocks(entries, "brand", { viewerId: null, now: NOW });
  assert.deepEqual(blocks.map((b) => b.key), ["brand:b2", "brand:b1", "brand:none"]);
  assert.deepEqual(blocks.map((b) => b.kind), ["brand", "brand", "noBrand"]);
  assert.equal(blocks[1].done, 1);
  assert.equal(blocks[1].total, 2);
  const P = { id: "p1", name: "Dự án A" };
  const projects = buildBlocks([e({ project: null }), e({ project: P })], "project", { viewerId: null, now: NOW });
  assert.deepEqual(projects.map((b) => b.key), ["project:p1", "project:none"]);
  assert.deepEqual(projects.map((b) => b.kind), ["project", "noProject"]);
});

test("OGS-318: Không gian — đúng 4 khối, mọi khách chung khối Khách hàng, thứ tự Khách · Tài chính · Nhân sự · OS", () => {
  const entries = [
    e({ workspace: "ai_os" }),
    e({ workspace: "client", customer: AN_PHAT }),
    e({ workspace: "client", customer: BIBO }),
    e({ workspace: "people" }),
    e({ workspace: "business" }),
    e({ workspace: "finance_legal", area: "CLIENTS", customer: ZEN }),
  ];
  const blocks = buildBlocks(entries, "space", { viewerId: null, now: NOW });
  assert.deepEqual(blocks.map((b) => b.key), ["space:client", "space:people", "space:ai_os"]);
  assert.equal(blocks[0].entries.length, 3);
  assert.equal(blocks[2].entries.length, 2);
});

test("OGS-318: Không nhóm — 1 khối, không có việc → không khối", () => {
  assert.deepEqual(buildBlocks([], "none", { viewerId: null, now: NOW }), []);
  const blocks = buildBlocks([e(), e()], "none", { viewerId: null, now: NOW });
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].kind, "all");
  assert.equal(blocks[0].total, 2);
});
