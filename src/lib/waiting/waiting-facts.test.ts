import { test } from "node:test";
import assert from "node:assert/strict";
import { codeReviewFactsOf, needsHumanFactsOf, personFact, type ItemFactsRow, type SubFactsRow } from "./waiting-facts";

const person = (id: string, opts: { bot?: boolean; admin?: boolean } = {}) => ({
  id,
  role: opts.admin ? "ADMIN" : "MEMBER",
  agentTokens: opts.bot ? [{ id: "t" }] : [],
});
const project = (owner: ReturnType<typeof person> | null) => ({ project: { owner } });

const item: ItemFactsRow = {
  reporter: person("b-po", { bot: true }),
  assignee: person("b-dev", { bot: true }),
  manager: null,
  planState: null,
  projectGroup: null,
  parent: { projectGroup: project(person("u-pic")), planState: null },
};

test("personFact: bot = có token, admin = role ADMIN", () => {
  assert.deepEqual(personFact(person("u1", { admin: true })), { id: "u1", isAgent: false, isAdmin: true });
  assert.deepEqual(personFact(person("b1", { bot: true })), { id: "b1", isAgent: true, isAdmin: false });
  assert.equal(personFact(null), null);
});

test("duyệt code — việc: PIC dự án của Epic cha, người tạo + người được giao của việc", () => {
  const f = codeReviewFactsOf(item, null, "b-dev");
  assert.equal(f.projectOwner?.id, "u-pic");
  assert.equal(f.reporter?.id, "b-po");
  assert.equal(f.assignee?.id, "b-dev");
  assert.deepEqual(f.managers, [null]);
});

test("duyệt code — subtask: người phụ trách subtask rồi việc cha; người tạo = của việc cha (như luật server); người được giao = của subtask", () => {
  const sub: SubFactsRow = { reporter: person("u-subrep"), assignee: person("b-dev2", { bot: true }), manager: person("u-submgr") };
  const f = codeReviewFactsOf({ ...item, manager: person("u-mgr") }, sub, "b-dev");
  assert.deepEqual(f.managers.map((m) => m?.id), ["u-submgr", "u-mgr"]);
  assert.equal(f.reporter?.id, "b-po");
  assert.equal(f.assignee?.id, "b-dev2");
});

test("cần người — việc: dự án của Epic cha, plan giữ theo plan_state việc + Epic cha", () => {
  const f = needsHumanFactsOf({ ...item, planState: "de-xuat" }, null, "b-dev", "ai:dang-code");
  assert.equal(f.project?.owner?.id, "u-pic");
  assert.equal(f.project?.planHeld, true);
  assert.equal(f.reporter?.id, "b-po");
  assert.equal(f.from, "ai:dang-code");
});

test("cần người — subtask: dự án của chính việc cha (Epic gắn dự án) trước; người tạo = người thật đầu tiên (subtask → việc cha)", () => {
  const sub: SubFactsRow = { reporter: person("b-x", { bot: true }), assignee: person("u-an"), manager: null };
  const own = { ...item, projectGroup: project(person("u-epic-pic")), reporter: person("u-item-rep") };
  const f = needsHumanFactsOf(own, sub, "b-dev", null);
  assert.equal(f.project?.owner?.id, "u-epic-pic");
  assert.equal(f.reporter?.id, "u-item-rep");
  assert.equal(f.assignee?.id, "u-an");
});

test("cần người — việc lẻ (không có Epic dự án) → project null", () => {
  const f = needsHumanFactsOf({ ...item, parent: null }, null, "b-dev", null);
  assert.equal(f.project, null);
});
