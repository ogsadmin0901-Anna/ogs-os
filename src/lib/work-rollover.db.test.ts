import { after, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Prisma, PrismaClient } from "@prisma/client";
import { dbNameOf, PROD_DB_NAME } from "../../prisma/db-guard";
import { rollOverWorkDates } from "@/lib/work-rollover";

// OGS-312 trên Postgres THẬT với dữ liệu giả — câu tự dời Ngày làm (rollOverWorkDates) + file SQL thêm cột. Mọi thứ chạy trong 1 giao dịch
// rồi HUỶ (ROLLBACK) → không để lại dữ liệu, không dời việc thật của DB thử. Chỉ chạy khi có DB thử (đã prisma db push):
//   ROLLOVER_TEST_DATABASE_URL=postgresql://…/agt_x node --import tsx --test src/lib/work-rollover.db.test.ts
// Từ chối DB thật (tên bắt đầu bằng "ogs_os").

const URL = process.env.ROLLOVER_TEST_DATABASE_URL;
const name = dbNameOf(URL) ?? "";
const skip = !URL ? "không có ROLLOVER_TEST_DATABASE_URL" : name.toLowerCase().startsWith(PROD_DB_NAME) ? `DB "${name}" là DB thật` : false;

const db = skip ? (null as unknown as PrismaClient) : new PrismaClient({ datasourceUrl: URL });
const TAG = `${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
const TODAY = "2026-12-27";
const day = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

class Rollback extends Error {}

/** Chạy `fn` trong giao dịch rồi huỷ — không ghi gì thật. */
async function inRollback(fn: (tx: Prisma.TransactionClient) => Promise<void>): Promise<void> {
  await assert.rejects(
    db.$transaction(async (tx) => {
      await fn(tx);
      throw new Rollback();
    }),
    (e: unknown) => e instanceof Rollback,
  );
}

after(async () => {
  if (!skip) await db.$disconnect();
});

test("AC1–AC3: dời đúng việc, Deadline giữ nguyên, quét 2 lần trong ngày chỉ +1, loại trừ Epic / Deal / việc gốc lặp / Xong / Hủy", { skip }, async () => {
  await inRollback(async (tx) => {
    const space = await tx.space.create({ data: { name: `ZZ 312 ${TAG}`, key: `Y${TAG}`.slice(0, 10) } });
    const type = async (typeName: string) => tx.workItemType.create({ data: { name: typeName, icon: "x", spaceId: space.id } });
    const [taskT, storyT, epicT, dealT] = [await type("Task"), await type("Story"), await type("Epic"), await type("Deal")];
    const item = (title: string, data: Partial<Prisma.WorkItemUncheckedCreateInput>) =>
      tx.workItem.create({ data: { title: `ZZ ${title} ${TAG}`, spaceId: space.id, startDate: day("2026-12-26"), deadline: day("2026-12-20"), ...data } });

    const task = await item("task", { typeId: taskT.id, rolloverCount: 2 });
    const story = await item("story", { typeId: storyT.id, status: "BLOCKED" });
    const untyped = await item("untyped", {});
    const future = await item("future", { typeId: taskT.id, startDate: day("2026-12-30") });
    const epic = await item("epic", { typeId: epicT.id });
    const deal = await item("deal", { typeId: dealT.id });
    const done = await item("done", { typeId: taskT.id, status: "DONE" });
    const cancelled = await item("cancelled", { typeId: taskT.id, status: "CANCELLED" });
    const proposed = await item("proposed", { typeId: taskT.id, intake: "PROPOSED" });
    const origin = await item("origin", { typeId: taskT.id });
    await tx.taskRecurrence.create({ data: { workItemId: origin.id, kind: "daily" } });
    const subOpen = await tx.subtask.create({ data: { title: `ZZ sub ${TAG}`, workItemId: epic.id, startDate: day("2026-12-25") } });
    const subDone = await tx.subtask.create({ data: { title: `ZZ sub done ${TAG}`, workItemId: task.id, startDate: day("2026-12-25"), status: "DONE" } });

    await rollOverWorkDates(tx, TODAY);
    await rollOverWorkDates(tx, TODAY); // AC2: lần quét thứ 2 cùng ngày

    const read = (id: string) => tx.workItem.findUniqueOrThrow({ where: { id }, select: { startDate: true, deadline: true, rolloverCount: true, updatedAt: true } });
    const t = await read(task.id);
    assert.equal(ymd(t.startDate), TODAY);
    assert.equal(t.rolloverCount, 3);
    assert.equal(ymd(t.deadline), "2026-12-20");
    assert.equal(t.updatedAt.getTime(), task.updatedAt.getTime());
    for (const moved of [story, untyped]) {
      const r = await read(moved.id);
      assert.deepEqual([ymd(r.startDate), r.rolloverCount], [TODAY, 1], moved.title);
    }
    assert.deepEqual([ymd((await read(future.id)).startDate), (await read(future.id)).rolloverCount], ["2026-12-30", 0]);
    for (const kept of [epic, deal, done, cancelled, proposed, origin]) {
      const r = await read(kept.id);
      assert.deepEqual([ymd(r.startDate), r.rolloverCount], ["2026-12-26", 0], kept.title);
    }
    const sub = (id: string) => tx.subtask.findUniqueOrThrow({ where: { id }, select: { startDate: true, rolloverCount: true } });
    assert.deepEqual(await sub(subOpen.id).then((r) => [ymd(r.startDate), r.rolloverCount]), [TODAY, 1]);
    assert.deepEqual(await sub(subDone.id).then((r) => [ymd(r.startDate), r.rolloverCount]), ["2026-12-25", 0]);

    // Ngày hôm sau: dời tiếp.
    await rollOverWorkDates(tx, "2026-12-28");
    assert.equal((await read(task.id)).rolloverCount, 4);
  });
});

test("AC7: chạy file SQL 2 lần không lỗi, không mất dữ liệu", { skip }, async () => {
  const sql = readFileSync(join(__dirname, "../../prisma/sql/2026-12-27-ogs312-ngay-lam-tu-doi.sql"), "utf8");
  const statements = sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  await inRollback(async (tx) => {
    const space = await tx.space.create({ data: { name: `ZZ 312 sql ${TAG}`, key: `X${TAG}`.slice(0, 10) } });
    const row = await tx.workItem.create({ data: { title: `ZZ sql ${TAG}`, spaceId: space.id, rolloverCount: 5 } });
    for (let i = 0; i < 2; i++) for (const s of statements) await tx.$executeRawUnsafe(s);
    const after = await tx.workItem.findUniqueOrThrow({ where: { id: row.id }, select: { rolloverCount: true } });
    assert.equal(after.rolloverCount, 5);
  });
});
