import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { dbNameOf, PROD_DB_NAME } from "../../../prisma/db-guard";
import { changeProjectCodeWith, ProjectCodeChangeError } from "@/lib/projects/project-code-change";
import { prismaProjectCodeStore } from "@/lib/projects/project-code-change-db";
import { nextProjectCode } from "@/lib/projects/project-code-db";
import { confirmProjects, previewProjects } from "@/lib/import/project-import";
import { PrismaProjectImportStore } from "@/lib/import/project-import-db";
import { referenceXlsx, SAMPLE_LINES, SAMPLE_SERVICES, sampleCustomers } from "@/lib/import/project-import-fixtures";

// OGS-115 trên Postgres THẬT với dữ liệu GIẢ (không làm trên production): đổi "OGS AI OS" PRJ001 → PRJ000 giữ nguyên liên kết
// (51 việc, nhóm việc, mục tiêu, lịch, chat) · 1 dòng nhật ký · bộ đếm không lùi · PRJ001 trống → nhập lô PRJ001–PRJ021 được →
// dự án tạo mới kế tiếp PRJ022 · đổi sang mã đã có bị chặn · 2 người đổi cùng lúc cùng mã → đúng 1 lượt qua.
// Chỉ chạy khi có DB thử (đã prisma db push + prisma/sql/bootstrap.sql):
//   PROJECT_IMPORT_TEST_DATABASE_URL=postgresql://…/agt_x node --import tsx --test src/lib/projects/project-code-change.db.test.ts
// Từ chối DB thật (tên bắt đầu bằng "ogs_os"). Dữ liệu tạo trong test có hậu tố riêng, xoá sau khi chạy.
// Chạy RIÊNG, không cùng lượt với project-import.db.test.ts: 2 file cùng tạo người "Nguyễn Thu Trang" → PIC trong file mẫu bị nhập nhằng.

const URL = process.env.PROJECT_IMPORT_TEST_DATABASE_URL;
const name = dbNameOf(URL) ?? "";
const skip = !URL ? "không có PROJECT_IMPORT_TEST_DATABASE_URL" : name.toLowerCase().startsWith(PROD_DB_NAME) ? `DB "${name}" là DB thật` : false;

const db = skip ? (null as unknown as PrismaClient) : new PrismaClient({ datasourceUrl: URL });
const TAG = Date.now().toString(36).slice(-5).toUpperCase();
const ids = { users: [] as string[], spaces: [] as string[], goals: [] as string[] };
let crmId = "";
let adminId = "";
let trangId = "";

async function space(type: "CRM" | "SCRUM", key: string) {
  const s = await db.space.create({ data: { name: `Test ${key}`, key: `${key}${TAG}`.slice(0, 10), type }, select: { id: true } });
  ids.spaces.push(s.id);
  return s.id;
}

const change = (projectId: string, newCode: string, userId = adminId) =>
  db.$transaction((tx) => changeProjectCodeWith(prismaProjectCodeStore(tx), { projectId, newCode, userId }));

const counterOf = async (spaceId: string) =>
  (await db.crmCodeCounter.findUnique({ where: { spaceId_key: { spaceId, key: "PRJ" } }, select: { value: true } }))?.value ?? null;

/** Mã dự án tạo tay kế tiếp — gọi đúng hàm cấp mã của app trong 1 transaction rồi huỷ (không tạo gì, bộ đếm không đổi). */
async function peekNextCode(spaceId: string): Promise<string> {
  let code = "";
  await db.$transaction(async (tx) => {
    code = await nextProjectCode(tx, spaceId);
    throw new Error("rollback");
  }).catch((e: unknown) => { if (!(e instanceof Error && e.message === "rollback")) throw e; });
  return code;
}

/** Mọi liên kết của dự án — đếm trước / sau khi đổi mã phải bằng nhau. */
async function linksOf(projectId: string) {
  const p = await db.spaceProject.findUniqueOrThrow({
    where: { id: projectId },
    select: {
      _count: { select: { epics: true, members: true, targets: true, goalLinks: true, crmCustomerLinks: true } },
      chatChannel: { select: { id: true } },
      epics: { select: { workItemId: true } },
    },
  });
  const epicIds = p.epics.map((e) => e.workItemId);
  const tasks = await db.workItem.count({ where: { parentId: { in: epicIds } } });
  const calendar = await db.workItem.count({ where: { parentId: { in: epicIds }, deadline: { not: null } } });
  const goals = await db.goalProject.findMany({ where: { projectId }, select: { goal: { select: { title: true } } } });
  return { ...p._count, chat: p.chatChannel?.id ?? null, tasks, calendar, goals: goals.map((g) => g.goal.title).sort() };
}

before(async () => {
  if (skip) return;
  const mk = async (username: string, fullName: string, role: "ADMIN" | "OPERATION" = "OPERATION") => {
    const u = await db.user.create({ data: { username: `${username}.${TAG}`.toLowerCase(), name: fullName, password: "x", role }, select: { id: true } });
    ids.users.push(u.id);
    return u.id;
  };
  adminId = await mk("admin.code", `Admin ${TAG}`, "ADMIN");
  trangId = await mk("trang.code", `Nguyễn Thu Trang`);
  crmId = await space("CRM", "C");
  await db.crmServiceCategory.createMany({ data: SAMPLE_SERVICES.map((n, i) => ({ spaceId: crmId, name: n, order: i })) });
  await db.crmCustomer.createMany({ data: sampleCustomers().map((c) => ({ spaceId: crmId, code: c.code, name: c.name })) });
});

after(async () => {
  if (skip) return;
  try {
    await db.importRecord.deleteMany({ where: { batch: { spaceId: { in: ids.spaces } } } });
    await db.importBatch.deleteMany({ where: { spaceId: { in: ids.spaces } } });
    await db.chatChannel.deleteMany({ where: { project: { spaceId: { in: ids.spaces } } } });
    await db.goal.deleteMany({ where: { id: { in: ids.goals } } });
    await db.workItem.deleteMany({ where: { spaceId: { in: ids.spaces }, parentId: { not: null } } });
    await db.workItem.deleteMany({ where: { spaceId: { in: ids.spaces } } });
    await db.space.deleteMany({ where: { id: { in: ids.spaces } } });
    await db.user.deleteMany({ where: { id: { in: ids.users } } });
  } finally {
    await db.$disconnect();
  }
});

test("AC1 + AC2 + AC5 + AC6: đổi OGS AI OS PRJ001 → PRJ000 giữ liên kết, ghi nhật ký, bộ đếm không lùi; nhập PRJ001–PRJ021 được; kế tiếp PRJ022", { skip }, async () => {
  const target = await space("SCRUM", "A");
  await db.spaceMember.create({ data: { spaceId: target, userId: trangId } });
  const ogs = await db.spaceProject.create({
    data: { spaceId: target, name: "OGS AI OS", projectCode: "PRJ001", isInternal: true, ownerId: trangId, members: { create: { userId: trangId } } },
    select: { id: true },
  });
  await db.crmCodeCounter.create({ data: { spaceId: target, key: "PRJ", value: 1 } });
  // 2 nhóm việc, 51 việc (có hạn → hiện ở lịch), mục tiêu "Revenue / 1 Staff ≥ 2 tỷ", nhóm chat.
  for (let g = 0; g < 2; g++) {
    const epic = await db.workItem.create({ data: { spaceId: target, title: `Nhóm ${g + 1}` }, select: { id: true } });
    await db.spaceProjectEpic.create({ data: { workItemId: epic.id, projectId: ogs.id, sortOrder: g } });
    const n = g === 0 ? 26 : 25;
    await db.workItem.createMany({
      data: Array.from({ length: n }, (_, i) => ({ spaceId: target, title: `Việc ${g + 1}.${i + 1}`, parentId: epic.id, deadline: new Date(Date.UTC(2026, 11, 1 + i)) })),
    });
  }
  const goal = await db.goal.create({ data: { title: "Revenue / 1 Staff ≥ 2 tỷ" }, select: { id: true } });
  ids.goals.push(goal.id);
  await db.goalProject.create({ data: { goalId: goal.id, projectId: ogs.id } });
  await db.chatChannel.create({ data: { name: "OGS AI OS", kind: "project", projectId: ogs.id } });

  const before = await linksOf(ogs.id);
  assert.equal(before.tasks, 51);
  assert.equal(before.epics, 2);
  assert.deepEqual(before.goals, ["Revenue / 1 Staff ≥ 2 tỷ"]);
  assert.ok(before.chat);

  const r = await change(ogs.id, " prj000 ");
  assert.deepEqual(r, { projectId: ogs.id, spaceId: target, oldCode: "PRJ001", newCode: "PRJ000" });
  assert.equal((await db.spaceProject.findUniqueOrThrow({ where: { id: ogs.id }, select: { projectCode: true } })).projectCode, "PRJ000");
  assert.deepEqual(await linksOf(ogs.id), before, "liên kết trước và sau bằng nhau");

  // AC5: 1 dòng nhật ký; bộ đếm không lùi (giữ 1).
  const logs = await db.spaceProjectCodeLog.findMany({ where: { projectId: ogs.id }, select: { oldCode: true, newCode: true, changedById: true, createdAt: true } });
  assert.equal(logs.length, 1);
  assert.deepEqual({ ...logs[0], createdAt: undefined }, { oldCode: "PRJ001", newCode: "PRJ000", changedById: adminId, createdAt: undefined });
  assert.ok(logs[0].createdAt instanceof Date);
  assert.equal(await counterOf(target), 1);

  // AC2: PRJ001 trống → nhập lô PRJ001–PRJ021 (OGS-112) không bị chặn vì trùng.
  assert.equal(await db.spaceProject.count({ where: { spaceId: target, projectCode: "PRJ001" } }), 0);
  const store = new PrismaProjectImportStore(db);
  const buf = referenceXlsx(SAMPLE_LINES);
  const p = await previewProjects(store, { spaceId: target, crmSpaceId: crmId, fileName: "SALES.xlsx", buf });
  assert.ok(p.ok);
  assert.equal(p.preview.totals.error, 0, JSON.stringify(p.preview.entries.filter((e) => e.reasons.length > 0).slice(0, 2)));
  const done = await confirmProjects(store, {
    spaceId: target, crmSpaceId: crmId, fileName: "SALES.xlsx", buf, expectedFileHash: p.preview.fileHash, expectedPlanHash: p.preview.planHash,
    confirmedById: adminId, confirmedByName: "Admin test", now: new Date(),
  });
  assert.equal(done.created, 21);
  assert.equal((await db.spaceProject.findFirstOrThrow({ where: { spaceId: target, projectCode: "PRJ001" }, select: { isInternal: true } })).isInternal, false);

  // AC6: lô có mã lớn nhất PRJ021 → dự án tạo mới nhận PRJ022.
  assert.equal(await counterOf(target), 21);
  assert.equal(await peekNextCode(target), "PRJ022");
  // OGS AI OS vẫn PRJ000, đủ liên kết.
  assert.deepEqual(await linksOf(ogs.id), before);
});

test("AC3: đổi sang mã đã có dự án khác giữ → chặn, không ghi gì; đổi lên mã lớn hơn bộ đếm → bộ đếm lên theo", { skip }, async () => {
  const target = await space("SCRUM", "B");
  const a = await db.spaceProject.create({ data: { spaceId: target, name: "Dự án A", projectCode: "PRJ001" }, select: { id: true } });
  await db.spaceProject.create({ data: { spaceId: target, name: "Dự án B", projectCode: "PRJ002" } });
  await db.crmCodeCounter.create({ data: { spaceId: target, key: "PRJ", value: 2 } });

  await assert.rejects(change(a.id, "PRJ002"), (e: unknown) => e instanceof ProjectCodeChangeError && e.reason === "taken" && e.values.name === "Dự án B");
  await assert.rejects(change(a.id, "PRJ1"), (e: unknown) => e instanceof ProjectCodeChangeError && e.reason === "format");
  await assert.rejects(change(a.id, "ABC001"), (e: unknown) => e instanceof ProjectCodeChangeError && e.reason === "format");
  assert.equal((await db.spaceProject.findUniqueOrThrow({ where: { id: a.id }, select: { projectCode: true } })).projectCode, "PRJ001");
  assert.equal(await db.spaceProjectCodeLog.count({ where: { projectId: a.id } }), 0);

  await change(a.id, "PRJ050");
  assert.equal(await counterOf(target), 50);
  assert.equal(await peekNextCode(target), "PRJ051");
});

test("2 người đổi cùng lúc sang cùng 1 mã → đúng 1 lượt qua, lượt kia bị chặn (trùng)", { skip }, async () => {
  const target = await space("SCRUM", "C2");
  const a = await db.spaceProject.create({ data: { spaceId: target, name: "Dự án A", projectCode: "PRJ001" }, select: { id: true } });
  const b = await db.spaceProject.create({ data: { spaceId: target, name: "Dự án B", projectCode: "PRJ002" }, select: { id: true } });
  const results = await Promise.allSettled([change(a.id, "PRJ009"), change(b.id, "PRJ009")]);
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  const failed = results.find((x) => x.status === "rejected") as PromiseRejectedResult;
  const reason = failed.reason as { code?: string };
  assert.ok(failed.reason instanceof ProjectCodeChangeError || reason.code === "P2002", String(failed.reason));
  assert.equal(await db.spaceProject.count({ where: { spaceId: target, projectCode: "PRJ009" } }), 1);
  assert.equal(await db.spaceProjectCodeLog.count({ where: { project: { spaceId: target } } }), 1);
});
