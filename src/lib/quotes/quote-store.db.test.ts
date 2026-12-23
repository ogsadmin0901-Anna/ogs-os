import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { dbNameOf, PROD_DB_NAME } from "../../../prisma/db-guard";
import { QuoteError, type ConfirmBody } from "./quote-model";
import { confirmQuote, createFirstQuote, createNextVersion, findAppendixAssignee, stepQuote, updateQuoteFile, type ConfirmHooks } from "./quote-store";

// OGS-176 trên Postgres THẬT với dữ liệu giả — AC1 (luồng duyệt + khoá file), AC2 (xác nhận sai phiên bản bị chặn, không ghi gì),
// AC3 (lưu xác nhận nhiều lần, kể cả GỌI SONG SONG → đúng 1 dòng xác nhận, đúng 1 việc Soạn phụ lục, khách đủ thông tin sang Active).
// OGS-218 AC3: việc Soạn phụ lục giao cho Finance V6.3 tạo tài khoản sớm nhất (bỏ bot, tài khoản khoá); không có ai → trống người làm.
// Chỉ chạy khi có DB thử (đã prisma db push + prisma/sql/2026-12-19-ogs176-quotes.sql rồi 2026-12-19-ogs176-r2-file-lock.sql):
//   QUOTE_TEST_DATABASE_URL=postgresql://…/agt_x node --import tsx --test src/lib/quotes/quote-store.db.test.ts
// Từ chối DB thật (tên bắt đầu bằng "ogs_os"). Dữ liệu thử mang hậu tố riêng, xoá sau khi chạy.

const URL = process.env.QUOTE_TEST_DATABASE_URL;
const name = dbNameOf(URL) ?? "";
const skip = !URL ? "không có QUOTE_TEST_DATABASE_URL" : name.toLowerCase().startsWith(PROD_DB_NAME) ? `DB "${name}" là DB thật` : false;

const db = skip ? (null as unknown as PrismaClient) : new PrismaClient({ datasourceUrl: URL });
const TAG = `${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
const ids = { users: [] as string[], spaces: [] as string[] };
let staffId = "";
let managerId = "";
let ceoId = "";
let crmSpaceId = "";
let finSpaceId = "";

const R2 = "https://files.example.test";
const file = (n: number) => `https://drive.example.test/bao-gia-${n}.pdf`;

/** Việc Soạn phụ lục bản thử: cùng dữ kiện như máy chủ (space HR & FIN, Clients + finance_legal, gắn khách + nhãn). Chậm cố ý để 2 lượt chồng nhau. */
const hooks: ConfirmHooks = {
  createAppendixTask: async (tx, ctx) => {
    await new Promise((r) => setTimeout(r, 40));
    const item = await tx.workItem.create({
      data: {
        title: `Soạn phụ lục ${TAG} v${ctx.quote.version}`,
        spaceId: finSpaceId,
        reporterId: ctx.recordedById,
        area: "CLIENTS",
        workspace: "finance_legal",
        brandId: ctx.brand.id,
        opsGroup: "FIN",
      },
    });
    await tx.crmCustomerWorkItem.create({ data: { customerId: ctx.customer.id, workItemId: item.id, createdById: ctx.recordedById } });
    return { id: item.id };
  },
};

async function makeCustomer(label: string, full: boolean) {
  const pitching = await db.crmProfileStatus.findFirstOrThrow({ where: { spaceId: crmSpaceId, name: "Pitching" } });
  const customer = await db.crmCustomer.create({
    data: {
      name: `ZZTEST Quote ${label} ${TAG}`,
      spaceId: crmSpaceId,
      profileStatusId: pitching.id,
      ...(full ? { legalEntity: "Công ty TNHH Thử", ownerId: managerId } : {}),
    },
  });
  if (full) await db.crmCustomerContact.create({ data: { customerId: customer.id, fullName: "Chị Lan", isPrimary: true } });
  const brand = await db.customerBrand.create({ data: { customerId: customer.id, name: `Nhãn ${label}` } });
  return { customer, brand };
}

/** Báo giá v2 đã gửi khách (v1 → thay thế) — đi đúng luồng AC1. */
async function sentV2(label: string, full: boolean) {
  const { customer, brand } = await makeCustomer(label, full);
  const v1 = await createFirstQuote(db, { brand: { id: brand.id, customerId: customer.id, name: brand.name }, fileUrl: file(1), userId: staffId });
  const v2 = await createNextVersion(db, { quoteId: v1.id, fileUrl: file(2), userId: staffId });
  await stepQuote(db, { quoteId: v2.id, action: "submit", userId: staffId });
  await stepQuote(db, { quoteId: v2.id, action: "mgr-approve", userId: managerId });
  await stepQuote(db, { quoteId: v2.id, action: "ceo-approve", userId: ceoId });
  await stepQuote(db, { quoteId: v2.id, action: "send", userId: managerId });
  return { customer, brand, v1, v2 };
}

const body = (version: number): ConfirmBody => ({
  confirmedVersion: version,
  confirmedAt: new Date(), // không trước ngày gửi (gửi = lúc chạy test)
  confirmerName: "Anh Minh",
  evidenceUrl: `${R2}/quotes/x-1-email.pdf`,
});

const httpStatusOf = (err: unknown) => (err instanceof QuoteError ? err.httpStatus : null);

async function appendixTasks(brandId: string) {
  return db.workItem.count({ where: { brandId, title: { startsWith: `Soạn phụ lục ${TAG}` } } });
}

before(async () => {
  if (skip) return;
  const mk = async (label: string) => {
    const u = await db.user.create({ data: { name: `ZZTEST ${label} ${TAG}`, username: `zztest-quote-${label}-${TAG}`.toLowerCase(), password: "x" } });
    ids.users.push(u.id);
    return u.id;
  };
  staffId = await mk("staff");
  managerId = await mk("manager");
  ceoId = await mk("ceo");
  const crm = await db.space.create({ data: { name: `ZZTEST CRM ${TAG}`, key: `Q${TAG}`.slice(0, 10), type: "CRM" } });
  const fin = await db.space.create({ data: { name: `ZZTEST HRFIN ${TAG}`, key: `F${TAG}`.slice(0, 10), type: "HR_FIN" } });
  crmSpaceId = crm.id;
  finSpaceId = fin.id;
  ids.spaces.push(crm.id, fin.id);
  await db.crmProfileStatus.createMany({
    data: [
      { spaceId: crmSpaceId, name: "Pitching", order: 0 },
      { spaceId: crmSpaceId, name: "Active", order: 3 },
    ],
  });
});

after(async () => {
  if (skip) return;
  await db.workItem.deleteMany({ where: { spaceId: { in: ids.spaces } } });
  // Xác nhận giữ dấu (onDelete Restrict) → xoá trước khi xoá khách.
  await db.quoteConfirmation.deleteMany({ where: { quote: { client: { spaceId: { in: ids.spaces } } } } });
  await db.crmCustomer.deleteMany({ where: { spaceId: { in: ids.spaces } } });
  await db.space.deleteMany({ where: { id: { in: ids.spaces } } });
  await db.customerChangeLog.deleteMany({ where: { userId: { in: ids.users } } });
  await db.user.deleteMany({ where: { id: { in: ids.users } } });
  await db.$disconnect();
});

test("AC1: tạo v1 → phiên bản mới v2 (v1 Đã thay thế) → nộp → duyệt để trình (Chờ CEO duyệt) → CEO duyệt (khoá file) → gửi", { skip }, async () => {
  const { customer, brand } = await makeCustomer("ac1", true);
  const v1 = await createFirstQuote(db, { brand: { id: brand.id, customerId: customer.id, name: brand.name }, fileUrl: file(1), userId: staffId });
  assert.equal(v1.version, 1);
  assert.equal(v1.status, "DRAFT");
  await assert.rejects(
    createFirstQuote(db, { brand: { id: brand.id, customerId: customer.id, name: brand.name }, fileUrl: file(1), userId: staffId }),
    (err) => httpStatusOf(err) === 409,
  );
  const v2 = await createNextVersion(db, { quoteId: v1.id, fileUrl: null, userId: staffId });
  assert.equal(v2.version, 2);
  assert.equal(v2.fileUrl, file(1), "không gửi file → dùng lại file bản cũ");
  assert.equal((await db.quote.findUniqueOrThrow({ where: { id: v1.id } })).status, "SUPERSEDED");
  await assert.rejects(createNextVersion(db, { quoteId: v1.id, fileUrl: null, userId: staffId }), (err) => httpStatusOf(err) === 409, "chỉ từ bản mới nhất");

  await assert.rejects(stepQuote(db, { quoteId: v2.id, action: "mgr-approve", userId: managerId }), (err) => httpStatusOf(err) === 409, "chưa nộp");
  // Đổi file chỉ ở Nháp.
  assert.equal((await updateQuoteFile(db, { quoteId: v2.id, fileUrl: file(2), userId: staffId })).fileUrl, file(2));
  assert.equal((await stepQuote(db, { quoteId: v2.id, action: "submit", userId: staffId })).status, "PENDING_MANAGER");
  // Đã nộp → không đổi file được (409), cả code lẫn trigger DB: Quản lý rà và CEO duyệt đúng file đã nộp.
  await assert.rejects(updateQuoteFile(db, { quoteId: v2.id, fileUrl: file(8), userId: staffId }), (err) => httpStatusOf(err) === 409);
  await assert.rejects(db.quote.update({ where: { id: v2.id }, data: { fileUrl: file(8) } }), "trigger chặn ở Chờ quản lý rà");
  const afterMgr = await stepQuote(db, { quoteId: v2.id, action: "mgr-approve", userId: managerId });
  assert.equal(afterMgr.status, "PENDING_CEO");
  assert.equal(afterMgr.mgrApprovedBy?.id, managerId);
  await assert.rejects(updateQuoteFile(db, { quoteId: v2.id, fileUrl: file(8), userId: staffId }), (err) => httpStatusOf(err) === 409, "Chờ CEO duyệt");
  await assert.rejects(db.quote.update({ where: { id: v2.id }, data: { fileUrl: file(8) } }), "trigger chặn ở Chờ CEO duyệt");
  const approved = await stepQuote(db, { quoteId: v2.id, action: "ceo-approve", userId: ceoId });
  assert.equal(approved.status, "CEO_APPROVED");
  assert.equal(approved.ceoApprovedBy?.id, ceoId);
  await assert.rejects(updateQuoteFile(db, { quoteId: v2.id, fileUrl: file(9), userId: staffId }), (err) => httpStatusOf(err) === 409);
  // Trigger DB chặn cả đường ghi khác (file SQL OGS-176).
  await assert.rejects(db.quote.update({ where: { id: v2.id }, data: { fileUrl: file(9) } }));
  const sent = await stepQuote(db, { quoteId: v2.id, action: "send", userId: managerId });
  assert.equal(sent.status, "SENT");
  assert.ok(sent.sentAt);
  assert.equal(sent.fileUrl, file(2));
});

test("AC2: báo giá v2 đã gửi, lưu xác nhận phiên bản 1 → 422, không có dòng xác nhận, không có việc, vẫn Đã gửi khách", { skip }, async () => {
  const { customer, brand, v1, v2 } = await sentV2("ac2", true);
  await assert.rejects(confirmQuote(db, { quoteId: v2.id, body: body(1), userId: managerId }, hooks), (err) => httpStatusOf(err) === 422);
  // Xác nhận trên bản cũ v1 (đã thay thế) cũng bị chặn.
  await assert.rejects(confirmQuote(db, { quoteId: v1.id, body: body(1), userId: managerId }, hooks), (err) => httpStatusOf(err) === 422);
  assert.equal(await db.quoteConfirmation.count({ where: { quoteId: { in: [v1.id, v2.id] } } }), 0);
  assert.equal(await appendixTasks(brand.id), 0);
  assert.equal((await db.quote.findUniqueOrThrow({ where: { id: v2.id } })).status, "SENT");
  const c = await db.crmCustomer.findUniqueOrThrow({ where: { id: customer.id }, select: { profileStatus: { select: { name: true } } } });
  assert.equal(c.profileStatus?.name, "Pitching");
  const logs = await db.customerChangeLog.findMany({ where: { customerId: customer.id, field: "quote", newValue: { contains: "từ chối" } } });
  assert.equal(logs.length, 2, "chỉ ghi lịch sử hoạt động của khách");
});

test("AC3: 5 lời gọi /confirm v2 SONG SONG + 1 lần gọi lại → đúng 1 dòng xác nhận, đúng 1 việc Soạn phụ lục, khách sang Active", { skip }, async () => {
  const { customer, brand, v2 } = await sentV2("ac3", true);
  const results = await Promise.all(Array.from({ length: 5 }, () => confirmQuote(db, { quoteId: v2.id, body: body(2), userId: managerId }, hooks)));
  assert.equal(results.filter((r) => r.kind === "created").length, 1);
  assert.equal(results.filter((r) => r.kind === "replayed").length, 4);
  const again = await confirmQuote(db, { quoteId: v2.id, body: body(2), userId: managerId }, hooks);
  assert.equal(again.kind, "replayed");

  const confirmations = await db.quoteConfirmation.findMany({ where: { quoteId: v2.id } });
  assert.equal(confirmations.length, 1);
  assert.equal(confirmations[0].result, "VALID");
  assert.equal(confirmations[0].confirmedVersion, 2);
  assert.ok(confirmations[0].appendixTaskId);
  assert.equal(await appendixTasks(brand.id), 1);
  const created = results.find((r) => r.kind === "created");
  assert.equal(created?.kind === "created" ? created.taskId : null, confirmations[0].appendixTaskId);
  assert.equal(created?.kind === "created" ? created.active.kind : null, "activated");
  assert.equal((await db.quote.findUniqueOrThrow({ where: { id: v2.id } })).status, "CONFIRMED");
  const c = await db.crmCustomer.findUniqueOrThrow({ where: { id: customer.id }, select: { status: true, profileStatus: { select: { name: true } } } });
  assert.equal(c.status, "ACTIVE", "OGS-169: trạng thái 5 giá trị đổi cùng lúc");
  assert.equal(c.profileStatus?.name, "Active");
  // Báo giá đã Khách xác nhận → không tạo được phiên bản mới.
  await assert.rejects(createNextVersion(db, { quoteId: v2.id, fileUrl: null, userId: staffId }), (err) => httpStatusOf(err) === 409);
});

test("Khách thiếu pháp nhân / PIC / đầu mối chính → vẫn lưu xác nhận + sinh việc, khách giữ trạng thái cũ, có cảnh báo", { skip }, async () => {
  const { customer, brand, v2 } = await sentV2("thieu", false);
  const r = await confirmQuote(db, { quoteId: v2.id, body: body(2), userId: managerId }, hooks);
  assert.equal(r.kind, "created");
  assert.equal(r.kind === "created" ? r.active.kind : null, "missing");
  assert.match(r.kind === "created" && r.active.kind === "missing" ? r.active.warning : "", /Pháp nhân ký HĐ, PIC nội bộ, Đầu mối chính/);
  assert.equal(await db.quoteConfirmation.count({ where: { quoteId: v2.id } }), 1);
  assert.equal(await appendixTasks(brand.id), 1);
  const c = await db.crmCustomer.findUniqueOrThrow({ where: { id: customer.id }, select: { profileStatus: { select: { name: true } } } });
  assert.equal(c.profileStatus?.name, "Pitching");
});

test("Ngày khách xác nhận trước ngày gửi → 422, không ghi xác nhận, không sinh việc, vẫn Đã gửi khách", { skip }, async () => {
  const { brand, v2 } = await sentV2("ngay", true);
  const early = { ...body(2), confirmedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) };
  await assert.rejects(confirmQuote(db, { quoteId: v2.id, body: early, userId: managerId }, hooks), (err) => httpStatusOf(err) === 422);
  assert.equal(await db.quoteConfirmation.count({ where: { quoteId: v2.id } }), 0);
  assert.equal(await appendixTasks(brand.id), 0);
  assert.equal((await db.quote.findUniqueOrThrow({ where: { id: v2.id } })).status, "SENT");
});

test("Khách có báo giá đã xác nhận → không xoá được khách / nhãn (giữ dấu xác nhận)", { skip }, async () => {
  const { customer, brand, v2 } = await sentV2("xoa", true);
  await confirmQuote(db, { quoteId: v2.id, body: body(2), userId: managerId }, hooks);
  await assert.rejects(db.crmCustomer.delete({ where: { id: customer.id } }));
  await assert.rejects(db.customerBrand.delete({ where: { id: brand.id } }));
  assert.equal(await db.quoteConfirmation.count({ where: { quoteId: v2.id } }), 1);
  // Khách chưa có xác nhận vẫn xoá được (báo giá nháp xoá theo).
  const other = await makeCustomer("xoa2", true);
  await createFirstQuote(db, { brand: { id: other.brand.id, customerId: other.customer.id, name: other.brand.name }, fileUrl: file(1), userId: staffId });
  await db.crmCustomer.delete({ where: { id: other.customer.id } });
  assert.equal(await db.quote.count({ where: { clientId: other.customer.id } }), 0);
});

test("Việc Soạn phụ lục lỗi → cả giao dịch huỷ: không có dòng xác nhận, báo giá vẫn Đã gửi khách", { skip }, async () => {
  const { brand, v2 } = await sentV2("loi", true);
  const failing: ConfirmHooks = {
    createAppendixTask: async () => {
      throw new Error("không tạo được việc");
    },
  };
  await assert.rejects(confirmQuote(db, { quoteId: v2.id, body: body(2), userId: managerId }, failing));
  assert.equal(await db.quoteConfirmation.count({ where: { quoteId: v2.id } }), 0);
  assert.equal(await appendixTasks(brand.id), 0);
  assert.equal((await db.quote.findUniqueOrThrow({ where: { id: v2.id } })).status, "SENT");
});

test("OGS-218 AC3: người làm Soạn phụ lục = Finance tạo sớm nhất (bỏ bot / tài khoản khoá); không có Finance → để trống", { skip }, async () => {
  const at = (min: number) => new Date(Date.UTC(2020, 0, 1, 0, min));
  const mk = async (label: string, data: { v63Role?: string; role?: "SYSTEM"; locked?: boolean; createdAt: Date }) => {
    const u = await db.user.create({
      data: {
        name: `ZZTEST ${label} ${TAG}`,
        username: `zztest-quote-${label}-${TAG}`.toLowerCase(),
        password: "x",
        v63Role: data.v63Role ?? null,
        ...(data.role ? { role: data.role } : {}),
        ...(data.locked ? { locked: true, accountStatus: "LOCKED" as const } : {}),
        createdAt: data.createdAt,
      },
    });
    ids.users.push(u.id);
    return u.id;
  };
  const bot = await mk("fin-bot", { v63Role: "fin", role: "SYSTEM", createdAt: at(1) });
  const locked = await mk("fin-khoa", { v63Role: "fin", locked: true, createdAt: at(2) });
  const notFin = await mk("khong-fin", { v63Role: "mgr", createdAt: at(3) });
  const byRole = await mk("fin-role", { createdAt: at(4) });
  const byColumn = await mk("fin-cot", { v63Role: "fin", createdAt: at(5) });
  const later = await mk("fin-sau", { v63Role: "fin", createdAt: at(6) });
  // Vai v63_fin chỉ gán qua bảng role (đồng bộ của setV63Role) — DB thử chưa có role này thì bỏ phần này.
  const role = await db.role.findUnique({ where: { key: "v63_fin" }, select: { id: true } });
  if (role) await db.userRoleAssignment.create({ data: { userId: byRole, roleId: role.id } });
  const mine = (list: string[]) => ({ id: { in: list } });

  const expected = role ? byRole : byColumn;
  assert.equal(await findAppendixAssignee(db, mine([bot, locked, notFin, byRole, byColumn, later])), expected);
  assert.equal(await findAppendixAssignee(db, mine([bot, locked, notFin])), null, "chỉ bot / khoá / không phải Finance → trống");

  // Đi đúng luồng lưu xác nhận: việc sinh ra mang người làm Finance.
  const scope = mine([bot, locked, notFin, byRole, byColumn, later]);
  const withAssignee: ConfirmHooks = {
    createAppendixTask: async (tx, ctx) => {
      const assigneeId = await findAppendixAssignee(tx, scope);
      const item = await tx.workItem.create({
        data: { title: `Soạn phụ lục ${TAG} v${ctx.quote.version}`, spaceId: finSpaceId, reporterId: ctx.recordedById, brandId: ctx.brand.id, assigneeId },
      });
      return { id: item.id };
    },
  };
  const { brand, v2 } = await sentV2("fin", true);
  const r = await confirmQuote(db, { quoteId: v2.id, body: body(2), userId: managerId }, withAssignee);
  assert.equal(r.kind, "created");
  const task = await db.workItem.findUniqueOrThrow({ where: { id: r.kind === "created" ? r.taskId : "" }, select: { assigneeId: true, brandId: true } });
  assert.deepEqual(task, { assigneeId: expected, brandId: brand.id });
});
