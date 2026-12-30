import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { dbNameOf, PROD_DB_NAME } from "../../../prisma/db-guard";
import { ActionError } from "@/lib/action-error";
import { CLIENT_STATUS_MSG, STATUS_RULE_MSG, type StatusChangeBy } from "@/lib/crm/client-status-model";
import { autoAdvanceCustomerStatus, loadIsLegacyClient, planCustomerStatus, setCustomerStatus } from "@/lib/crm/customer-status-db";
import { DEFAULT_PROFILE_STATUSES } from "@/lib/crm/customer-catalog-model";

// OGS-169 trên Postgres THẬT với dữ liệu giả — hàm ghi trạng thái chung (setCustomerStatus): Đã hủy bắt buộc lý do (AC4), ghi kèm Trạng thái
// hồ sơ cũ theo ánh xạ ngược (màn cũ hiện đúng — AC5), rời Đã hủy giữ lý do, CHECK của file SQL chặn ghi thẳng Đã hủy không lý do.
// OGS-394: chọn tay theo luật khách cũ / khách mới / CEO (không còn luật Active cũ), tự đổi chỉ tiến lên, Lịch sử ghi "cách đổi". Chỉ chạy khi có DB thử (đã prisma db push + prisma/sql/2026-12-19-ogs169-clients.sql):
//   CLIENTS_TEST_DATABASE_URL=postgresql://…/agt_x node --import tsx --test src/lib/crm/customer-status.db.test.ts
// Từ chối DB thật (tên bắt đầu bằng "ogs_os"). Dữ liệu thử mang hậu tố riêng, xoá sau khi chạy.

const URL = process.env.CLIENTS_TEST_DATABASE_URL;
const name = dbNameOf(URL) ?? "";
const skip = !URL ? "không có CLIENTS_TEST_DATABASE_URL" : name.toLowerCase().startsWith(PROD_DB_NAME) ? `DB "${name}" là DB thật` : false;

const db = skip ? (null as unknown as PrismaClient) : new PrismaClient({ datasourceUrl: URL });
const TAG = `${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
let userId = "";
let spaceId = "";
const statusIds = new Map<string, string>();

before(async () => {
  if (skip) return;
  const user = await db.user.create({ data: { username: `zz169${TAG}`.toLowerCase(), name: `ZZ 169 ${TAG}`, password: "x" } });
  userId = user.id;
  const space = await db.space.create({ data: { name: `ZZ Clients ${TAG}`, key: `Z${TAG}`.slice(0, 10), type: "CRM" } });
  spaceId = space.id;
  for (const [order, statusName] of DEFAULT_PROFILE_STATUSES.entries()) {
    const row = await db.crmProfileStatus.create({ data: { spaceId, name: statusName, order } });
    statusIds.set(statusName, row.id);
  }
});

after(async () => {
  if (skip) return;
  await db.space.deleteMany({ where: { id: spaceId } });
  await db.user.deleteMany({ where: { id: userId } });
  await db.$disconnect();
});

async function customer(label: string, legacy = "Pitching", createdAt?: Date) {
  return db.crmCustomer.create({
    data: { name: `ZZ ${label} ${TAG}`, spaceId, profileStatusId: statusIds.get(legacy) ?? null, status: "PITCHING", ...(createdAt ? { createdAt } : {}) },
  });
}

const CEO: StatusChangeBy = { by: "manual", isCeo: true };
const STAFF: StatusChangeBy = { by: "manual", isCeo: false };
const set = (customerId: string, request: Parameters<typeof setCustomerStatus>[1]["request"], change: StatusChangeBy = CEO) =>
  db.$transaction((tx) => setCustomerStatus(tx, { customerId, spaceId, request, change, userId }));

const read = (id: string) =>
  db.crmCustomer.findUniqueOrThrow({ where: { id }, select: { status: true, cancelReason: true, profileStatus: { select: { name: true } } } });

test("AC4: sang CANCELLED không lý do → lỗi, không ghi; có lý do → lưu lý do + Trạng thái hồ sơ cũ = Cancel + lịch sử", { skip }, async () => {
  const c = await customer("cancel");
  await assert.rejects(set(c.id, { status: "CANCELLED" }), (e: unknown) => e instanceof ActionError && e.message === CLIENT_STATUS_MSG.cancelReasonRequired);
  await assert.rejects(set(c.id, { status: "CANCELLED", cancelReason: "   " }), (e: unknown) => e instanceof ActionError && e.message === CLIENT_STATUS_MSG.cancelReasonRequired);
  assert.equal((await read(c.id)).status, "PITCHING");

  await set(c.id, { status: "CANCELLED", cancelReason: "  Khách dừng ngân sách  " });
  assert.deepEqual(await read(c.id), { status: "CANCELLED", cancelReason: "Khách dừng ngân sách", profileStatus: { name: "Cancel" } });
  const logs = await db.customerChangeLog.findMany({ where: { customerId: c.id }, select: { field: true, oldValue: true, newValue: true }, orderBy: { field: "asc" } });
  assert.deepEqual(logs, [
    { field: "cancelReason", oldValue: null, newValue: "Khách dừng ngân sách" },
    { field: "profileStatus", oldValue: "Pitching", newValue: "Cancel" },
    { field: "status", oldValue: "PITCHING", newValue: "CANCELLED" },
    { field: "statusSource", oldValue: null, newValue: "manual" },
  ]);

  // Rời Đã hủy → giữ lý do cũ; trạng thái hồ sơ cũ theo ánh xạ ngược.
  await set(c.id, { status: "PAUSED" });
  assert.deepEqual(await read(c.id), { status: "PAUSED", cancelReason: "Khách dừng ngân sách", profileStatus: { name: "Pending" } });
  // Lý do mới khi không ở Đã hủy → lỗi.
  await assert.rejects(set(c.id, { cancelReason: "abc" }), (e: unknown) => e instanceof ActionError && e.message === CLIENT_STATUS_MSG.cancelReasonNotCancelled);
});

test("màn cũ chọn mục Cancel không lý do → chặn; chọn Sign off → ACTIVE (giữ mục Sign off), không còn luật Active cũ", { skip }, async () => {
  const c = await customer("legacy", "Dealing contract");
  await assert.rejects(
    set(c.id, { legacy: { id: statusIds.get("Cancel")!, name: "Cancel" } }),
    (e: unknown) => e instanceof ActionError && e.message === CLIENT_STATUS_MSG.cancelReasonRequired,
  );
  // OGS-394: chọn tay không kiểm pháp nhân / PIC / đầu mối chính.
  await set(c.id, { legacy: { id: statusIds.get("Sign off")!, name: "Sign off" } });
  assert.deepEqual(await read(c.id), { status: "ACTIVE", cancelReason: null, profileStatus: { name: "Sign off" } });
  // status và mục cũ mâu thuẫn → lỗi.
  await assert.rejects(
    set(c.id, { status: "PAUSED", legacy: { id: statusIds.get("Cancel")!, name: "Cancel" } }),
    (e: unknown) => e instanceof ActionError && e.message === CLIENT_STATUS_MSG.statusConflict,
  );
  // Giá trị lạ → lỗi.
  await assert.rejects(set(c.id, { status: "SIGN_OFF" }), (e: unknown) => e instanceof ActionError && e.message === CLIENT_STATUS_MSG.statusInvalid);
});

test("tạo khách: mặc định PITCHING + mục Pitching; chọn Cancel khi tạo phải có lý do", { skip }, async () => {
  const plan = await db.$transaction((tx) =>
    planCustomerStatus(tx, { customerId: null, spaceId, current: null, request: {}, change: STAFF }),
  );
  assert.deepEqual(plan?.fields, { status: "PITCHING", profileStatusId: statusIds.get("Pitching"), cancelReason: null });
  await assert.rejects(
    db.$transaction((tx) =>
      planCustomerStatus(tx, { customerId: null, spaceId, current: null, request: { status: "CANCELLED" }, change: CEO }),
    ),
    (e: unknown) => e instanceof ActionError && e.message === CLIENT_STATUS_MSG.cancelReasonRequired,
  );
  // OGS-394: tạo khách mới chọn ngay Đang hoạt động — người thường bị chặn (gợi ý bước), CEO được.
  await assert.rejects(
    db.$transaction((tx) => planCustomerStatus(tx, { customerId: null, spaceId, current: null, request: { status: "ACTIVE" }, change: STAFF })),
    (e: unknown) => e instanceof ActionError && e.message === STATUS_RULE_MSG.needApprovalEmail,
  );
  const ceo = await db.$transaction((tx) => planCustomerStatus(tx, { customerId: null, spaceId, current: null, request: { status: "ACTIVE" }, change: CEO }));
  assert.equal(ceo?.fields.status, "ACTIVE");
});

test("OGS-394: khách mới — người thường chỉ chọn tay Tạm hoãn / Ngưng hoạt động; CEO chọn mọi ô", { skip }, async () => {
  const c = await customer("new394");
  assert.equal(await db.$transaction((tx) => loadIsLegacyClient(tx, c.id)), false);
  await assert.rejects(set(c.id, { status: "ACTIVE" }, STAFF), (e: unknown) => e instanceof ActionError && e.message === STATUS_RULE_MSG.needApprovalEmail);
  await assert.rejects(set(c.id, { status: "NEGOTIATING" }, STAFF), (e: unknown) => e instanceof ActionError && e.message === STATUS_RULE_MSG.needQuoteSent);
  assert.equal((await read(c.id)).status, "PITCHING");
  await set(c.id, { status: "PAUSED" }, STAFF);
  assert.equal((await read(c.id)).status, "PAUSED");
  // Từ Tạm hoãn quay lại 3 ô đầu: vẫn chỉ CEO.
  await assert.rejects(set(c.id, { status: "PITCHING" }, STAFF), (e: unknown) => e instanceof ActionError && e.message === STATUS_RULE_MSG.needQuoteSent);
  await set(c.id, { status: "ACTIVE" }, CEO);
  assert.equal((await read(c.id)).status, "ACTIVE");
});

test("OGS-394: khách cũ (tạo trước mốc, chưa báo giá đã gửi) — người thường chọn tay cả 5 ô, Lịch sử ghi đổi tay", { skip }, async () => {
  const c = await customer("old394", "Dealing contract", new Date("2026-06-01T00:00:00Z"));
  assert.equal(await db.$transaction((tx) => loadIsLegacyClient(tx, c.id)), true);
  await set(c.id, { status: "ACTIVE" }, STAFF);
  assert.equal((await read(c.id)).status, "ACTIVE");
  const logs = await db.customerChangeLog.findMany({ where: { customerId: c.id, field: { in: ["status", "statusSource"] } }, select: { field: true, newValue: true }, orderBy: { field: "asc" } });
  assert.deepEqual(logs, [
    { field: "status", newValue: "ACTIVE" },
    { field: "statusSource", newValue: "manual" },
  ]);
  await set(c.id, { status: "PITCHING" }, STAFF);
  assert.equal((await read(c.id)).status, "PITCHING");
});

test("OGS-394: tự đổi chỉ tiến lên — gửi báo giá → Đang đàm phán HĐ; đã Đang hoạt động / Tạm hoãn thì giữ nguyên", { skip }, async () => {
  const c = await customer("auto394");
  const auto = (step: "quote_sent" | "approval_email") => db.$transaction((tx) => autoAdvanceCustomerStatus(tx, { customerId: c.id, step, userId }));
  await auto("quote_sent");
  assert.equal((await read(c.id)).status, "NEGOTIATING");
  const src = await db.customerChangeLog.findFirst({ where: { customerId: c.id, field: "statusSource" }, select: { newValue: true } });
  assert.equal(src?.newValue, "quote_sent");
  await auto("approval_email");
  assert.equal((await read(c.id)).status, "ACTIVE");
  assert.equal(await auto("quote_sent"), null);
  assert.equal((await read(c.id)).status, "ACTIVE");
  await set(c.id, { status: "PAUSED" }, STAFF);
  assert.equal(await auto("approval_email"), null);
  assert.equal((await read(c.id)).status, "PAUSED");
});

test("CHECK của file SQL: ghi thẳng CANCELLED không lý do bị DB chặn", { skip }, async () => {
  const c = await customer("check");
  await assert.rejects(db.crmCustomer.update({ where: { id: c.id }, data: { status: "CANCELLED" } }), /crm_customer_cancel_reason_chk/);
  await assert.rejects(db.crmCustomer.update({ where: { id: c.id }, data: { status: "CANCELLED", cancelReason: "  " } }), /crm_customer_cancel_reason_chk/);
  await assert.rejects(db.crmCustomer.update({ where: { id: c.id }, data: { paymentTerm: -1 } }), /crm_customer_payment_term_chk/);
});
