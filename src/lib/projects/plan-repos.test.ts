// node:test — chạy: npx tsx --test src/lib/projects/plan-repos.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { countLackingRepo, lackingRepoNote, lacksRepo, taskRepoRefs } from "@/lib/projects/plan-repos";

const OPTIONS = [
  { key: "arena-qms", name: "Ogs OS" },
  { key: "arena-be", name: "Backend" },
];

const BOT = { isAgent: true };
const PERSON = { isAgent: false };
const task = (over: Partial<{ status: string; assignee: { isAgent?: boolean } | null; repos: unknown[] }> = {}) => ({
  status: "TODO",
  assignee: BOT,
  repos: [] as unknown[],
  ...over,
});

test("taskRepoRefs: giữ thứ tự chọn, bỏ trùng / repo đã tắt hoặc đã xoá", () => {
  assert.deepEqual(taskRepoRefs(["arena-be", "old", "arena-qms", "arena-be"], OPTIONS), [
    { key: "arena-be", name: "Backend" },
    { key: "arena-qms", name: "Ogs OS" },
  ]);
  assert.deepEqual(taskRepoRefs([], OPTIONS), []);
  assert.deepEqual(taskRepoRefs(["arena-qms"], []), []);
});

test("lacksRepo: chỉ việc giao Agent, chưa xong, chưa có repo", () => {
  assert.equal(lacksRepo(task(), true), true);
  assert.equal(lacksRepo(task({ repos: [{ key: "arena-qms" }] }), true), false);
  assert.equal(lacksRepo(task({ status: "DONE" }), true), false);
  assert.equal(lacksRepo(task({ assignee: PERSON }), true), false);
  assert.equal(lacksRepo(task({ assignee: null }), true), false);
});

test("lacksRepo: chưa có repo nào trong danh sách (Agent làm repo mặc định như cũ) → không cảnh báo", () => {
  assert.equal(lacksRepo(task(), false), false);
});

test("countLackingRepo: đếm trên mọi epic; không có danh sách repo → 0", () => {
  const groups = [
    { tasks: [task(), task({ repos: ["x"] }), task({ assignee: PERSON })] },
    { tasks: [task(), task({ status: "DONE" })] },
  ];
  assert.equal(countLackingRepo(groups, true), 2);
  assert.equal(countLackingRepo(groups, false), 0);
  assert.equal(countLackingRepo([], true), 0);
});

test("lackingRepoNote: câu cho hộp Duyệt plan, rỗng khi đủ repo", () => {
  assert.equal(lackingRepoNote(0), "");
  assert.equal(lackingRepoNote(3), "3 việc giao Agent chưa chọn repo — Agent Dev sẽ hỏi Agent PO chọn repo trước khi làm.");
});
