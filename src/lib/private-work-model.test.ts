import { test } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import {
  PRIVATE_AGENT_MSG,
  PRIVATE_ASSIGNEE_MSG,
  PRIVATE_OWNER_ONLY_MSG,
  PRIVATE_REPORTER_MSG,
  buildPrivacyIndex,
  canViewPrivateRow,
  decidePrivacyViewer,
  mergeWhere,
  needsPrivacyScope,
  notificationPrivacyWhere,
  privacyWhereFor,
  privateAssigneeBlocked,
  privateWorkWhere,
  privateWorkWhereForAgent,
  privateWorkWhereForUser,
  privateWriteError,
  scopePrivateArgs,
  workItemIdsInLink,
  type PrivacyRow,
  type PrivacyViewer,
} from "./private-work-model";

// OGS-175 — việc Riêng tư chỉ người tạo thấy; agent / bot / MCP / connector không bao giờ thấy.

const A = "usr_owner_a";
const B = "usr_member_b";
const CEO = "usr_ceo_admin";
const owner: PrivacyViewer = { kind: "user", userId: A };
const other: PrivacyViewer = { kind: "user", userId: B };
const ceo: PrivacyViewer = decidePrivacyViewer({ sessionUserId: CEO, sessionRole: "ADMIN" });
const agent: PrivacyViewer = { kind: "agent" };
const none: PrivacyViewer = { kind: "none" };

const index = buildPrivacyIndex(Prisma.dmmf.datamodel.models);

// ---------- Bộ chạy điều kiện Prisma tối giản (chỉ những gì privateWorkWhere dùng) ----------

type Row = { id: string; isPrivate: boolean; reporterId: string | null; parentId: string | null; parent?: Row | null };

function matches(where: unknown, row: Row | null | undefined): boolean {
  if (!row) return false;
  const w = where as Record<string, unknown>;
  return Object.entries(w).every(([key, value]) => {
    if (key === "AND") return (value as unknown[]).every((sub) => matches(sub, row));
    if (key === "OR") return (value as unknown[]).some((sub) => matches(sub, row));
    if (key === "NOT") return !matches(value, row);
    if (key === "parent") return matches((value as { is: unknown }).is, row.parent ?? null);
    return (row as unknown as Record<string, unknown>)[key] === value;
  });
}

const item = (over: Partial<Row> = {}): Row => ({ id: "w1", isPrivate: false, reporterId: B, parentId: null, ...over });
const privateOfA = item({ id: "wa", isPrivate: true, reporterId: A });
const childOfPrivate = item({ id: "wc", reporterId: B, parentId: privateOfA.id, parent: privateOfA });
const grandChild = item({ id: "wg", reporterId: B, parentId: childOfPrivate.id, parent: childOfPrivate });

test("người xem: agent / bot làm thay / MCP luôn là agent; app & Web là người; bot đăng nhập Web vẫn là agent", () => {
  assert.deepEqual(decidePrivacyViewer({ agentUserId: "bot" }), agent);
  // Bot chạy `?for=A` (runAsAgent(A)) hoặc làm thay A (runAsPerson) → vẫn agent, kể cả việc của chính A.
  assert.deepEqual(decidePrivacyViewer({ agentUserId: A }), agent);
  assert.deepEqual(decidePrivacyViewer({ personUserId: A }), agent);
  assert.deepEqual(decidePrivacyViewer({ mcpUserId: A }), agent);
  assert.deepEqual(decidePrivacyViewer({ mobileUserId: A }), owner);
  assert.deepEqual(decidePrivacyViewer({ sessionUserId: A, sessionRole: "DEV" }), owner);
  assert.deepEqual(decidePrivacyViewer({ sessionUserId: "bot", sessionRole: "SYSTEM" }), agent);
  assert.deepEqual(decidePrivacyViewer({}), none);
  // Quản trị / CEO không có quyền vượt: chỉ là 1 người xem thường.
  assert.deepEqual(ceo, { kind: "user", userId: CEO });
});

test("AC1 / AC2: việc Riêng tư chỉ người tạo thấy — người khác, CEO / Quản trị, agent, job nền đều không", () => {
  const visible = (v: PrivacyViewer, row: Row) => matches(privateWorkWhere(v), row);
  assert.equal(visible(owner, privateOfA), true);
  assert.equal(visible(other, privateOfA), false);
  assert.equal(visible(ceo, privateOfA), false);
  assert.equal(visible(agent, privateOfA), false);
  assert.equal(visible(none, privateOfA), false);
  // Việc thường: ai cũng thấy (quyền space / Mức bảo mật lọc ở chỗ khác).
  for (const v of [owner, other, ceo, agent, none]) assert.equal(visible(v, item()), true);
  // Bản cho người / cho agent khớp bản chung.
  assert.deepEqual(privateWorkWhereForUser(A), privateWorkWhere(owner));
  assert.deepEqual(privateWorkWhereForAgent(), privateWorkWhere(agent));
});

test("việc con / cháu của việc Riêng tư ẩn theo việc cha (kể cả do người khác tạo)", () => {
  assert.equal(matches(privateWorkWhere(owner), childOfPrivate), true);
  assert.equal(matches(privateWorkWhere(other), childOfPrivate), false);
  assert.equal(matches(privateWorkWhere(other), grandChild), false);
  assert.equal(matches(privateWorkWhere(agent), grandChild), false);
  assert.equal(matches(privateWorkWhere(owner), grandChild), true);
});

test("vòng gửi nhắc việc (system) thấy mọi việc để chủ việc vẫn được nhắc; không model nào bị lọc", () => {
  const system: PrivacyViewer = { kind: "system" };
  assert.deepEqual(privateWorkWhere(system), {});
  assert.equal(canViewPrivateRow(privateOfA, system), true);
  assert.equal(privacyWhereFor(index, "WorkItem", system), null);
  assert.equal(privacyWhereFor(index, "Comment", system), null);
});

test("canViewPrivateRow cùng luật với privateWorkWhere", () => {
  const rows: PrivacyRow[] = [privateOfA, childOfPrivate, grandChild, item()];
  for (const v of [owner, other, ceo, agent, none]) {
    for (const r of rows) assert.equal(canViewPrivateRow(r, v), matches(privateWorkWhere(v), r as Row), `${v.kind} ${(r as Row).id}`);
  }
});

test("AC3 / luật ghi: Riêng tư chỉ giao cho người tạo; chỉ người tạo bật / tắt; agent không bật; không đổi người tạo", () => {
  const base = { isPrivate: false, reporterId: A, assigneeId: null };
  // Tạo: bật + người làm là người khác → lỗi; là mình / trống → được.
  assert.equal(privateWriteError({ actorId: A, actorIsAgent: false, before: null, after: { ...base, isPrivate: true, assigneeId: B } }), PRIVATE_ASSIGNEE_MSG);
  assert.equal(privateWriteError({ actorId: A, actorIsAgent: false, before: null, after: { ...base, isPrivate: true, assigneeId: A } }), null);
  assert.equal(privateWriteError({ actorId: A, actorIsAgent: false, before: null, after: { ...base, isPrivate: true } }), null);
  // Agent tạo việc Riêng tư → chặn (không bao giờ đọc lại được).
  assert.equal(privateWriteError({ actorId: "bot", actorIsAgent: true, before: null, after: { ...base, reporterId: "bot", isPrivate: true } }), PRIVATE_AGENT_MSG);
  // Sửa: người khác bật / tắt → chặn.
  assert.equal(privateWriteError({ actorId: CEO, actorIsAgent: false, before: base, after: { ...base, isPrivate: true } }), PRIVATE_OWNER_ONLY_MSG);
  // Việc đang Riêng tư: giao cho B → chặn; bỏ trống → được; đổi người tạo → chặn.
  const priv = { ...base, isPrivate: true };
  assert.equal(privateWriteError({ actorId: A, actorIsAgent: false, before: priv, after: { ...priv, assigneeId: B } }), PRIVATE_ASSIGNEE_MSG);
  assert.equal(privateWriteError({ actorId: A, actorIsAgent: false, before: priv, after: { ...priv, assigneeId: null } }), null);
  assert.equal(privateWriteError({ actorId: A, actorIsAgent: false, before: priv, after: { ...priv, reporterId: B } }), PRIVATE_REPORTER_MSG);
  // AC5: bật Riêng tư khi việc đã có người khác theo dõi / bình luận → được (họ chỉ bị ẩn).
  assert.equal(privateWriteError({ actorId: A, actorIsAgent: false, before: base, after: priv }), null);
  // Tắt Riêng tư rồi giao cho B cùng lúc → được.
  assert.equal(privateWriteError({ actorId: A, actorIsAgent: false, before: priv, after: { ...base, assigneeId: B } }), null);
  // Sửa việc thường không đụng cờ → không bị luật này chặn (kể cả agent).
  assert.equal(privateWriteError({ actorId: "bot", actorIsAgent: true, before: { ...base, reporterId: B }, after: { ...base, reporterId: B, assigneeId: "bot" } }), null);
});

test("form: báo lỗi ngay khi bật Riêng tư mà người làm là người khác", () => {
  assert.equal(privateAssigneeBlocked({ isPrivate: true, assigneeId: B, ownerId: A }), true);
  assert.equal(privateAssigneeBlocked({ isPrivate: true, assigneeId: A, ownerId: A }), false);
  assert.equal(privateAssigneeBlocked({ isPrivate: true, assigneeId: "", ownerId: A }), false);
  assert.equal(privateAssigneeBlocked({ isPrivate: false, assigneeId: B, ownerId: A }), false);
});

test("mergeWhere giữ khoá unique ở tầng ngoài (findUnique) và nối AND sẵn có", () => {
  const extra = { isPrivate: false };
  assert.deepEqual(mergeWhere(undefined, extra), extra);
  assert.deepEqual(mergeWhere({ id: "x" }, extra), { id: "x", AND: [extra] });
  assert.deepEqual(mergeWhere({ id: "x", AND: { spaceId: "s" } }, extra), { id: "x", AND: [{ spaceId: "s" }, extra] });
  assert.deepEqual(mergeWhere({ AND: [{ a: 1 }] }, extra), { AND: [{ a: 1 }, extra] });
});

test("scopePrivateArgs: mọi thao tác đọc WorkItem đều có điều kiện; aggregate lấy số kế tiếp thì không", () => {
  const cond = privateWorkWhere(other);
  for (const op of ["findMany", "findFirst", "findFirstOrThrow", "findUnique", "findUniqueOrThrow", "count", "groupBy"]) {
    const out = scopePrivateArgs(index, "WorkItem", op, { where: { id: "w1" } }, other) as { where: Record<string, unknown> };
    assert.equal(out.where.id, "w1", op);
    assert.deepEqual(out.where.AND, [cond], op);
  }
  // findMany() / count() không đối số vẫn bị lọc.
  assert.deepEqual(scopePrivateArgs(index, "WorkItem", "count", undefined, other), { where: cond });
  // Số KEY-n / thứ tự Backlog kế tiếp: không lọc (tránh cấp trùng số với việc Riêng tư của người khác).
  const seq = { where: { spaceId: "s" }, _max: { taskNumber: true } };
  assert.deepEqual(scopePrivateArgs(index, "WorkItem", "aggregate", seq, other), seq);
  // Tổng số liệu (báo cáo) thì lọc.
  const sum = scopePrivateArgs(index, "WorkItem", "aggregate", { _sum: { timeSpent: true } }, other) as { where: unknown };
  assert.deepEqual(sum.where, cond);
  // Ghi: không đổi where.
  const upd = { where: { id: "w1" }, data: { title: "x" } };
  assert.deepEqual(scopePrivateArgs(index, "WorkItem", "update", upd, other), upd);
});

test("scopePrivateArgs: quan hệ danh sách tới việc trong include / select / _count được lọc (lồng nhiều tầng)", () => {
  const wi = privateWorkWhere(agent);
  const out = scopePrivateArgs(
    index,
    "Space",
    "findMany",
    {
      include: {
        workItems: { where: { status: "TODO" }, include: { comments: true, children: { select: { id: true } } } },
        _count: { select: { workItems: true, members: true } },
      },
    },
    agent,
  ) as { include: Record<string, Record<string, unknown>> };
  const workItems = out.include.workItems as { where: Record<string, unknown>; include: Record<string, { where: unknown }> };
  assert.deepEqual(workItems.where, { status: "TODO", AND: [wi] });
  assert.deepEqual(workItems.include.children.where, wi);
  assert.deepEqual(workItems.include.comments.where, privacyWhereFor(index, "Comment", agent));
  const count = out.include._count as { select: Record<string, unknown> };
  assert.deepEqual(count.select.workItems, { where: wi });
  assert.equal(count.select.members, true);
});

test("model gắn với việc (bình luận, file, giờ làm, lịch, subtask, nhắc việc…) ẩn theo việc", () => {
  for (const model of ["Subtask", "Comment", "Attachment", "TimeLog", "TimeBlock", "TaskActivity", "WorkReminder", "WorkItemLink", "SubtaskActivity", "AgentMemory", "Bug"]) {
    assert.ok(privacyWhereFor(index, model, agent), `${model} chưa được lọc`);
  }
  // Subtask: việc cha phải thấy được.
  assert.deepEqual(privacyWhereFor(index, "Subtask", other), { AND: [{ workItem: { is: privateWorkWhere(other) } }] });
  // Bình luận không gắn việc (gắn khách, goal…) vẫn hiện: điều kiện cho phép workItemId = null.
  const comment = privacyWhereFor(index, "Comment", other) as { AND: Record<string, unknown>[] };
  assert.ok(comment.AND.some((part) => JSON.stringify(part).includes('"workItemId":null')));
  // Model không liên quan việc → không đổi.
  assert.equal(privacyWhereFor(index, "User", other), null);
  const read = scopePrivateArgs(index, "User", "findMany", { where: { locked: false } }, other);
  assert.deepEqual(read, { where: { locked: false } });
  // Đọc bình luận top-level → lọc.
  const c = scopePrivateArgs(index, "Comment", "findMany", { where: { workItemId: "wa" } }, other) as { where: Record<string, unknown> };
  assert.equal(c.where.workItemId, "wa");
  assert.ok(Array.isArray(c.where.AND));
});

test("needsPrivacyScope: chỉ đọc phiên khi truy vấn đụng việc", () => {
  assert.equal(needsPrivacyScope(index, "WorkItem", "findMany", {}), true);
  assert.equal(needsPrivacyScope(index, "Comment", "count", {}), true);
  assert.equal(needsPrivacyScope(index, "Notification", "findMany", {}), true);
  assert.equal(needsPrivacyScope(index, "User", "findMany", { select: { id: true, name: true } }), false);
  assert.equal(needsPrivacyScope(index, "User", "findMany", { select: { assignedWorkItems: true } }), true);
  assert.equal(needsPrivacyScope(index, "Space", "findUnique", { include: { _count: { select: { workItems: true } } } }), true);
  assert.equal(needsPrivacyScope(index, "WorkItem", "update", { where: { id: "x" }, data: {} }), false);
  assert.equal(needsPrivacyScope(index, undefined, "findMany", {}), false);
});

test("AC5: thông báo cũ trỏ tới việc Riêng tư bị ẩn; link khác giữ nguyên", () => {
  assert.equal(notificationPrivacyWhere([]), null);
  const id = "abcdefghijklmnopqrstuvwx";
  assert.deepEqual(notificationPrivacyWhere([id]), { OR: [{ link: null }, { NOT: { OR: [{ link: { contains: id } }] } }] });
  assert.deepEqual(workItemIdsInLink(`/spaces/s1/work-items/${id}`), [id]);
  assert.deepEqual(workItemIdsInLink(`/my-work/${id}`), [id]);
  assert.deepEqual(workItemIdsInLink(`/all-work/${id}?x=1`), [id]);
  assert.deepEqual(workItemIdsInLink(`/spaces/s1/backlog?item=${id}`), [id]);
  assert.deepEqual(workItemIdsInLink("/goals/g1"), []);
  assert.deepEqual(workItemIdsInLink(null), []);
});
