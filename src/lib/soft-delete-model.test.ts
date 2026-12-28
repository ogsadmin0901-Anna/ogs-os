import { test } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import {
  SOFT_DELETE_KEEP_RELATIONS,
  SOFT_DELETE_PROJECT_CHILDREN,
  SOFT_DELETE_PROJECT_KEEP,
  buildSoftDeleteIndex,
  detachDeletedRows,
  isRowVisible,
  needsSoftDeleteScope,
  scopeSoftDeleteArgs,
  softDeleteWhereFor,
} from "./soft-delete-model";

// OGS-374 — lọc xoá mềm Task / Project ở client `db`: luật lọc + subtask / Bug ẩn theo việc cha + Epic / dự án đã xoá → null.

const index = buildSoftDeleteIndex(Prisma.dmmf.datamodel.models);
const models = Prisma.dmmf.datamodel.models;

test("mọi quan hệ tới WorkItem / Subtask / SpaceProject đều đã xếp loại (ẩn theo hoặc ở lại có lý do)", () => {
  const missing: string[] = [];
  for (const model of models) {
    for (const f of model.fields) {
      if (f.kind !== "object" || f.isList || !f.relationFromFields?.length) continue;
      const key = `${model.name}.${f.name}`;
      if (f.type === "SpaceProject" && !SOFT_DELETE_PROJECT_CHILDREN.has(key) && !(key in SOFT_DELETE_PROJECT_KEEP)) missing.push(key);
    }
  }
  assert.deepEqual(missing, [], "quan hệ mới tới dự án — thêm vào SOFT_DELETE_PROJECT_CHILDREN hoặc SOFT_DELETE_PROJECT_KEEP");
  for (const key of [...Object.keys(SOFT_DELETE_KEEP_RELATIONS), ...SOFT_DELETE_PROJECT_CHILDREN, ...Object.keys(SOFT_DELETE_PROJECT_KEEP)]) {
    const [modelName, field] = key.split(".");
    assert.ok(models.find((m) => m.name === modelName)?.fields.some((f) => f.name === field), `${key} không còn trong schema`);
  }
});

test("đọc việc / dự án: thêm deletedAt = null; giữ khoá unique ở tầng ngoài (findUnique)", () => {
  const out = scopeSoftDeleteArgs(index, "WorkItem", "findUnique", { where: { id: "w1" } }) as { where: Record<string, unknown> };
  assert.equal(out.where.id, "w1");
  assert.deepEqual(out.where.AND, [{ deletedAt: null }]);
  const proj = scopeSoftDeleteArgs(index, "SpaceProject", "findMany", undefined) as { where: unknown };
  assert.deepEqual(proj.where, { deletedAt: null });
  const count = scopeSoftDeleteArgs(index, "WorkItem", "count", { where: { spaceId: "s" } }) as { where: Record<string, unknown> };
  assert.deepEqual(count.where.AND, [{ deletedAt: null }]);
});

test("số kế tiếp (aggregate chỉ _max) không lọc — mã của việc đã xoá không cấp lại", () => {
  const args = { where: { spaceId: "s" }, _max: { taskNumber: true } };
  assert.deepEqual(scopeSoftDeleteArgs(index, "WorkItem", "aggregate", args), args);
  const sum = scopeSoftDeleteArgs(index, "WorkItem", "aggregate", { _sum: { points: true } }) as { where: unknown };
  assert.deepEqual(sum.where, { deletedAt: null });
});

test("ghi (update / delete) không lọc where", () => {
  const args = { where: { id: "w1" }, data: { deletedAt: null } };
  assert.deepEqual(scopeSoftDeleteArgs(index, "WorkItem", "update", args), args);
  assert.equal(needsSoftDeleteScope(index, "WorkItem", "update", args), false);
});

test("subtask, Bug, bình luận, file, giờ làm, việc lặp ẩn theo việc cha đã xoá", () => {
  for (const model of ["Subtask", "Bug", "Comment", "Attachment", "TimeLog", "TaskRecurrence", "WorkReminder", "TaskActivity"]) {
    const cond = softDeleteWhereFor(index, model);
    assert.ok(cond, model);
    assert.match(JSON.stringify(cond), /"deletedAt":null/, model);
  }
  assert.deepEqual(softDeleteWhereFor(index, "Subtask"), { workItem: { is: { deletedAt: null } } });
  // Bình luận của subtask: qua subtask → việc cha.
  assert.match(JSON.stringify(softDeleteWhereFor(index, "Comment")), /"subtask":\{"is":\{"workItem":\{"is":\{"deletedAt":null\}\}\}\}/);
});

test("việc con (Story dưới Epic) KHÔNG ẩn theo cha; việc / hợp đồng / ngân sách trỏ tới dự án đã xoá vẫn hiện", () => {
  assert.deepEqual(softDeleteWhereFor(index, "WorkItem"), { deletedAt: null });
  for (const model of ["Idea", "Annex", "Budget", "FinContract", "ChatChannel", "IdempotencyKey"]) {
    assert.equal(softDeleteWhereFor(index, model), null, model);
  }
  // Phần con của dự án ẩn theo dự án.
  assert.match(JSON.stringify(softDeleteWhereFor(index, "SpaceProjectMember")), /"project":\{"is":\{"deletedAt":null\}\}/);
  // Liên kết dự án ↔ Epic: ẩn khi dự án HOẶC Epic đã xoá.
  const link = JSON.stringify(softDeleteWhereFor(index, "SpaceProjectEpic"));
  assert.match(link, /"project":\{"is":\{"deletedAt":null\}\}/);
  assert.match(link, /"workItem":\{"is":\{"deletedAt":null\}\}/);
});

test("include danh sách + _count: thêm where; subtask của chính việc không xét lại cha", () => {
  const out = scopeSoftDeleteArgs(index, "WorkItem", "findMany", {
    include: { children: true, subtasks: true, _count: { select: { children: true, subtasks: true } } },
  }) as { include: Record<string, { where?: unknown; select?: Record<string, { where?: unknown }> }> };
  assert.deepEqual(out.include.children.where, { deletedAt: null });
  assert.equal(out.include.subtasks as unknown, true, "subtasks của 1 việc đã thấy → không thêm điều kiện");
  assert.deepEqual(out.include._count.select!.children.where, { deletedAt: null });
  const space = scopeSoftDeleteArgs(index, "Space", "findUnique", { where: { id: "s" }, select: { _count: { select: { workItems: true } } } }) as {
    select: { _count: { select: { workItems: { where: unknown } } } };
  };
  assert.deepEqual(space.select._count.select.workItems.where, { deletedAt: null });
});

test("Epic cha đã xoá → parent = null; cột nạp thêm bị bỏ khỏi kết quả", () => {
  const original = { where: { id: "w1" }, select: { id: true, parent: { select: { id: true, title: true } } } };
  const scoped = scopeSoftDeleteArgs(index, "WorkItem", "findFirst", original) as { select: { parent: { select: Record<string, unknown> } } };
  assert.equal(scoped.select.parent.select.deletedAt, true);
  const deleted = { id: "w1", parent: { id: "e1", title: "Epic", deletedAt: new Date() } };
  assert.deepEqual(detachDeletedRows(index, "WorkItem", original, scoped, deleted), { id: "w1", parent: null });
  const alive = { id: "w2", parent: { id: "e2", title: "Epic", deletedAt: null } };
  assert.deepEqual(detachDeletedRows(index, "WorkItem", original, scoped, [alive]), [{ id: "w2", parent: { id: "e2", title: "Epic" } }]);
});

test("dự án đã xoá của Epic (projectGroup → project) → nhóm dự án = null; còn dự án → giữ, bỏ cột nạp thêm", () => {
  const original = { include: { projectGroup: { include: { project: { select: { id: true, name: true } } } } } };
  const scoped = scopeSoftDeleteArgs(index, "WorkItem", "findMany", original);
  const rows = [
    { id: "e1", projectGroup: { projectId: "p1", workItemId: "e1", project: { id: "p1", name: "A", deletedAt: new Date() }, workItem: { deletedAt: null } } },
    { id: "e2", projectGroup: { projectId: "p2", workItemId: "e2", project: { id: "p2", name: "B", deletedAt: null }, workItem: { deletedAt: null } } },
  ];
  const out = detachDeletedRows(index, "WorkItem", original, scoped, rows) as typeof rows;
  assert.equal(out[0].projectGroup, null);
  assert.deepEqual(out[1].projectGroup, { projectId: "p2", workItemId: "e2", project: { id: "p2", name: "B" } });
});

test("isRowVisible: cùng luật với điều kiện where", () => {
  assert.equal(isRowVisible(index, "WorkItem", { deletedAt: null }), true);
  assert.equal(isRowVisible(index, "WorkItem", { deletedAt: new Date() }), false);
  assert.equal(isRowVisible(index, "Subtask", { workItemId: "w", workItem: { deletedAt: new Date() } }), false);
  assert.equal(isRowVisible(index, "Space", { id: "s" }), true);
});

test("truy vấn không đụng việc / dự án thì không đi qua bộ lọc", () => {
  assert.equal(needsSoftDeleteScope(index, "User", "findMany", { where: { id: "u" } }), false);
  assert.equal(needsSoftDeleteScope(index, "User", "findMany", { include: { assignedWorkItems: true } }), true);
  assert.equal(needsSoftDeleteScope(index, "Comment", "findMany", {}), true);
});
