import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { dbNameOf, PROD_DB_NAME } from "../../../prisma/db-guard";
import { preSignTaskWhere } from "@/lib/annexes/annex-model";
import { PROJECT_ISSUE_MSG, PROJECT_PREPARING_STATUS, ProjectIssueError, issuedBeforeMessage } from "./project-issue-model";
import { issueQuoteProject, type QuoteIssueHooks, type QuoteIssueInput } from "./project-issue-store";

// OGS-368 trên Postgres THẬT với dữ liệu giả — AC1 (báo giá CEO duyệt + email → PRJ «Chuẩn bị», phụ lục «Chưa soạn», đúng 1 việc Soạn phụ
// lục — đã có thì dùng lại), AC2 (báo giá chưa CEO duyệt / sai phiên bản / Đã thay thế / thiếu link email → 422, không có PRJ), AC3 (1 xác
// nhận = 1 PRJ: bấm 2 lần / GỬI CÙNG LÚC → đúng 1 PRJ, lượt sau trả về PRJ cũ «Xác nhận này đã cấp …»; khoá duy nhất là chốt cuối), AC5 (việc
// trước ký vào PRJ giữ mã).
// Chỉ chạy khi có DB thử (đã prisma db push + các file prisma/sql, gồm 2026-12-29-ogs368-prj-quote-annex.sql):
//   PROJECT_ISSUE_TEST_DATABASE_URL=postgresql://…/agt_x node --import tsx --test src/lib/projects/project-issue-store.db.test.ts
// Từ chối DB thật (tên bắt đầu bằng "ogs_os"). Dữ liệu thử mang hậu tố riêng, xoá sau khi chạy.

const URL = process.env.PROJECT_ISSUE_TEST_DATABASE_URL;
const name = dbNameOf(URL) ?? "";
const skip = !URL ? "không có PROJECT_ISSUE_TEST_DATABASE_URL" : name.toLowerCase().startsWith(PROD_DB_NAME) ? `DB "${name}" là DB thật` : false;

const db = skip ? (null as unknown as PrismaClient) : new PrismaClient({ datasourceUrl: URL });
const TAG = `${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
const ids = { users: [] as string[], spaces: [] as string[] };
let financeId = "";
let ceoId = "";
let crmSpaceId = "";
let seq = 0;

const EMAIL = "https://mail.example.test/thread/1";
const statusOf = (err: unknown) => (err instanceof ProjectIssueError ? err.httpStatus : null);

/** Móc máy chủ tối giản (chậm cố ý để 2 lượt chồng nhau): tạo PRJ + nối khách, gắn việc trước ký theo preSignTaskWhere, việc Soạn phụ lục. */
const hooks: QuoteIssueHooks = {
  createProject: async (tx, ctx) => {
    await new Promise((r) => setTimeout(r, 60));
    seq += 1;
    const p = await tx.spaceProject.create({ data: { spaceId: ctx.customer.spaceId, name: ctx.projectName, projectCode: `T${TAG}${seq}`.slice(0, 20), startDate: ctx.startDate }, select: { id: true } });
    await tx.crmCustomerProject.create({ data: { customerId: ctx.customer.id, projectId: p.id } });
    return p;
  },
  attachTasks: async (tx, ctx) => {
    const tasks = await tx.workItem.findMany({ where: preSignTaskWhere({ spaceId: ctx.customer.spaceId, customerId: ctx.customer.id, brandId: ctx.brand.id }), select: { id: true } });
    if (tasks.length === 0) return 0;
    const epic = await tx.workItem.create({ data: { title: ctx.projectName, spaceId: ctx.customer.spaceId, reporterId: ctx.userId } });
    await tx.spaceProjectEpic.create({ data: { workItemId: epic.id, projectId: ctx.projectId } });
    const moved = await tx.workItem.updateMany({ where: { id: { in: tasks.map((t) => t.id) }, parentId: null }, data: { parentId: epic.id } });
    return moved.count;
  },
  createAppendixTask: async (tx, ctx) =>
    tx.workItem.create({ data: { title: `Soạn phụ lục v${ctx.quote.version} ${TAG}`, spaceId: ctx.customer.spaceId, reporterId: ctx.recordedById }, select: { id: true } }),
};

async function brandWithQuotes(label: string, quotes: { version: number; status: "CEO_APPROVED" | "PENDING_CEO" | "SUPERSEDED" | "DRAFT"; approved?: boolean }[]) {
  const customer = await db.crmCustomer.create({ data: { name: `ZZTEST Issue ${label} ${TAG}`, spaceId: crmSpaceId } });
  const brand = await db.customerBrand.create({ data: { customerId: customer.id, name: `Nhãn ${label}` } });
  const rows = [];
  for (const q of quotes) {
    rows.push(
      await db.quote.create({
        data: {
          clientId: customer.id,
          brandId: brand.id,
          version: q.version,
          fileUrl: `https://drive.example.test/bg-${label}-${q.version}.pdf`,
          status: q.status,
          createdById: financeId,
          ...(q.approved ?? q.status === "CEO_APPROVED" ? { ceoApprovedAt: new Date(), ceoApprovedById: ceoId } : {}),
        },
      }),
    );
  }
  return { customer, brand, quotes: rows };
}

function inputOf(c: { customer: { id: string; name: string; spaceId: string; ownerId: string | null }; brand: { id: string; name: string } }, quote: { id: string }, version: number): QuoteIssueInput {
  return {
    customer: c.customer,
    brand: c.brand,
    name: `PRJ ${c.brand.name}`,
    ownerId: financeId,
    startDate: new Date("2027-01-04T00:00:00Z"),
    endDate: null,
    quoteId: quote.id,
    quoteVersion: version,
    emailUrl: EMAIL,
    services: [],
    userId: financeId,
  };
}

before(async () => {
  if (skip) return;
  const mk = async (label: string) => {
    const u = await db.user.create({ data: { name: `ZZTEST ${label} ${TAG}`, username: `zztest-issue-${label}-${TAG}`.toLowerCase(), password: "x" } });
    ids.users.push(u.id);
    return u.id;
  };
  financeId = await mk("finance");
  ceoId = await mk("ceo");
  const crm = await db.space.create({ data: { name: `ZZTEST CRM ${TAG}`, key: `I${TAG}`.slice(0, 10), type: "CRM" } });
  crmSpaceId = crm.id;
  ids.spaces.push(crm.id);
});

after(async () => {
  if (skip) return;
  await db.annex.deleteMany({ where: { createdById: { in: ids.users } } });
  await db.workItem.deleteMany({ where: { spaceId: { in: ids.spaces } } });
  await db.spaceProject.deleteMany({ where: { spaceId: { in: ids.spaces } } });
  // Xác nhận báo giá chặn xoá khách (onDelete Restrict) → xoá trước.
  await db.quoteConfirmation.deleteMany({ where: { recordedById: { in: ids.users } } });
  await db.crmCustomer.deleteMany({ where: { spaceId: { in: ids.spaces } } });
  await db.space.deleteMany({ where: { id: { in: ids.spaces } } });
  await db.user.deleteMany({ where: { id: { in: ids.users } } });
  await db.$disconnect();
});

test("AC1: báo giá CEO duyệt + email → PRJ «Chuẩn bị», phụ lục «Chưa soạn», đúng 1 việc Soạn phụ lục; AC5: việc trước ký vào PRJ giữ mã", { skip }, async () => {
  const c = await brandWithQuotes("ac1", [{ version: 1, status: "SUPERSEDED", approved: true }, { version: 2, status: "CEO_APPROVED" }]);
  const task = await db.workItem.create({ data: { title: `Việc trước ký ${TAG}`, spaceId: crmSpaceId, reporterId: financeId, brandId: c.brand.id, taskNumber: 4343 } });
  await db.crmCustomerWorkItem.create({ data: { customerId: c.customer.id, workItemId: task.id, createdById: financeId } });

  const out = await issueQuoteProject(db, inputOf(c, c.quotes[1], 2), hooks);
  assert.equal(out.appendixCreated, true);
  assert.equal(out.attachedTasks, 1);
  const p = await db.spaceProject.findUniqueOrThrow({
    where: { id: out.projectId },
    select: { contractStatus: true, quoteConfirmationId: true, quoteVersion: true, customerEmailUrl: true, brandId: true, annexId: true },
  });
  assert.deepEqual(p, { contractStatus: PROJECT_PREPARING_STATUS, quoteConfirmationId: out.confirmationId, quoteVersion: 2, customerEmailUrl: EMAIL, brandId: c.brand.id, annexId: null });
  const annex = await db.annex.findUniqueOrThrow({ where: { id: out.annexId }, select: { status: true, projectId: true, number: true, sourceTaskId: true, quoteId: true } });
  assert.deepEqual(annex, { status: "NOT_STARTED", projectId: out.projectId, number: null, sourceTaskId: out.appendixTaskId, quoteId: c.quotes[1].id });
  assert.equal(await db.annexHistory.count({ where: { annexId: out.annexId } }), 1, "lịch sử có dòng tạo «Chưa soạn»");
  const confirmation = await db.quoteConfirmation.findUniqueOrThrow({ where: { quoteId: c.quotes[1].id } });
  assert.equal(confirmation.evidenceUrl, EMAIL);
  assert.equal(confirmation.appendixTaskId, out.appendixTaskId);
  assert.equal((await db.quote.findUniqueOrThrow({ where: { id: c.quotes[1].id } })).status, "CONFIRMED");
  assert.equal(await db.workItem.count({ where: { title: `Soạn phụ lục v2 ${TAG}`, spaceId: crmSpaceId } }), 1, "đúng 1 việc Soạn phụ lục");
  const moved = await db.workItem.findUniqueOrThrow({ where: { id: task.id }, select: { taskNumber: true, parent: { select: { projectGroup: { select: { projectId: true } } } } } });
  assert.equal(moved.parent?.projectGroup?.projectId, out.projectId);
  assert.equal(moved.taskNumber, 4343, "mã việc giữ nguyên");
});

test("AC1: xác nhận đã có việc Soạn phụ lục → dùng lại, không tạo việc thứ 2", { skip }, async () => {
  const c = await brandWithQuotes("reuse", [{ version: 1, status: "CEO_APPROVED" }]);
  const existing = await db.workItem.create({ data: { title: `Soạn phụ lục cũ ${TAG}`, spaceId: crmSpaceId, reporterId: financeId } });
  await db.quoteConfirmation.create({
    data: { quoteId: c.quotes[0].id, confirmedVersion: 1, confirmedAt: new Date(), confirmerName: "Khách", evidenceUrl: EMAIL, recordedById: financeId, result: "VALID", appendixTaskId: existing.id },
  });
  await db.quote.update({ where: { id: c.quotes[0].id }, data: { status: "CONFIRMED" } });
  const out = await issueQuoteProject(db, inputOf(c, c.quotes[0], 1), hooks);
  assert.equal(out.appendixCreated, false);
  assert.equal(out.appendixTaskId, existing.id);
});

test("AC2: báo giá chưa CEO duyệt / sai phiên bản → 422 báo phiên bản đúng, không có PRJ", { skip }, async () => {
  const c = await brandWithQuotes("ac2", [{ version: 1, status: "CEO_APPROVED" }, { version: 2, status: "PENDING_CEO" }]);
  const before = await db.spaceProject.count({ where: { spaceId: crmSpaceId } });
  await assert.rejects(issueQuoteProject(db, inputOf(c, c.quotes[1], 2), hooks), (err) => statusOf(err) === 422 && /chưa được CEO duyệt.*v1/.test((err as Error).message));
  await assert.rejects(issueQuoteProject(db, inputOf(c, c.quotes[0], 2), hooks), (err) => statusOf(err) === 422 && /phiên bản CEO đã duyệt đúng là v1/.test((err as Error).message), "form thấy v2 nhưng gửi bản v1");
  assert.equal(await db.spaceProject.count({ where: { spaceId: crmSpaceId } }), before);
  assert.equal(await db.quoteConfirmation.count({ where: { quoteId: { in: c.quotes.map((q) => q.id) } } }), 0, "không ghi xác nhận");
});

test("AC3 (v3): bấm Tạo 2 lần nối tiếp → lần 2 trả về PRJ cũ; GỬI CÙNG LÚC → đúng 1 PRJ, cả 2 lượt ra cùng PRJ", { skip }, async () => {
  const c = await brandWithQuotes("ac3", [{ version: 1, status: "CEO_APPROVED" }]);
  const first = await issueQuoteProject(db, inputOf(c, c.quotes[0], 1), hooks);
  assert.equal(first.alreadyIssued, false);
  const code = (await db.spaceProject.findUniqueOrThrow({ where: { id: first.projectId }, select: { projectCode: true } })).projectCode;
  const again = await issueQuoteProject(db, inputOf(c, c.quotes[0], 1), hooks);
  assert.equal(again.alreadyIssued, true);
  assert.equal(again.projectId, first.projectId);
  assert.equal(again.issuedMessage, issuedBeforeMessage(code ?? ""));
  assert.equal(await db.annex.count({ where: { quoteId: c.quotes[0].id } }), 1);

  const d = await brandWithQuotes("song", [{ version: 1, status: "CEO_APPROVED" }]);
  const results = await Promise.all([issueQuoteProject(db, inputOf(d, d.quotes[0], 1), hooks), issueQuoteProject(db, inputOf(d, d.quotes[0], 1), hooks)]);
  assert.equal(results.filter((r) => !r.alreadyIssued).length, 1, "đúng 1 lượt tạo");
  assert.equal(results[0].projectId, results[1].projectId, "lượt sau trả về đúng PRJ của lượt trước");
  const confirmation = await db.quoteConfirmation.findUniqueOrThrow({ where: { quoteId: d.quotes[0].id }, select: { id: true } });
  assert.equal(await db.spaceProject.count({ where: { quoteConfirmationId: confirmation.id } }), 1);
  assert.equal(await db.annex.count({ where: { quoteId: d.quotes[0].id } }), 1, "đúng 1 phụ lục");
});

test("AC3: khoá duy nhất là chốt chặn cuối — PRJ thứ hai trỏ cùng xác nhận bị DB từ chối", { skip }, async () => {
  const c = await brandWithQuotes("khoa", [{ version: 1, status: "CEO_APPROVED" }]);
  const out = await issueQuoteProject(db, inputOf(c, c.quotes[0], 1), hooks);
  await assert.rejects(db.spaceProject.create({ data: { spaceId: crmSpaceId, name: "lách", quoteConfirmationId: out.confirmationId } }));
});

test("AC2 (v3): báo giá Đã thay thế → 422 báo chọn đúng phiên bản; thiếu link email (xác nhận chưa có link) → 422; xác nhận đã ghi link → dùng link đó", { skip }, async () => {
  const c = await brandWithQuotes("thay", [{ version: 1, status: "SUPERSEDED", approved: true }, { version: 2, status: "CEO_APPROVED" }]);
  await assert.rejects(
    issueQuoteProject(db, inputOf(c, c.quotes[0], 1), hooks),
    (err) => statusOf(err) === 422 && (err as Error).message === "Báo giá v1 đã được thay bằng phiên bản mới — chọn đúng phiên bản v2",
  );
  await assert.rejects(
    issueQuoteProject(db, { ...inputOf(c, c.quotes[1], 2), emailUrl: null }, hooks),
    (err) => statusOf(err) === 422 && (err as Error).message === PROJECT_ISSUE_MSG.emailRequired,
  );
  assert.equal(await db.quoteConfirmation.count({ where: { quoteId: { in: c.quotes.map((q) => q.id) } } }), 0, "không ghi xác nhận");

  const r = await brandWithQuotes("daghi", [{ version: 1, status: "CEO_APPROVED" }]);
  await db.quoteConfirmation.create({
    data: { quoteId: r.quotes[0].id, confirmedVersion: 1, confirmedAt: new Date(), confirmerName: "Khách", evidenceUrl: "https://mail.example.test/da-ghi", recordedById: financeId, result: "VALID" },
  });
  const out = await issueQuoteProject(db, { ...inputOf(r, r.quotes[0], 1), emailUrl: null, goalNote: "Ghi chú", workingLink: "https://drive.example.test/w" }, hooks);
  const p = await db.spaceProject.findUniqueOrThrow({ where: { id: out.projectId }, select: { customerEmailUrl: true, goalNote: true, endDate: true } });
  assert.equal(p.customerEmailUrl, "https://mail.example.test/da-ghi");
  assert.equal(p.goalNote, "Ghi chú");
  assert.equal(await db.spaceProjectFile.count({ where: { projectId: out.projectId, url: "https://drive.example.test/w" } }), 1, "Working link vào File dự án");
});
