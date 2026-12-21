import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { dbNameOf, PROD_DB_NAME } from "../../../prisma/db-guard";
import { ActionError } from "@/lib/action-error";
import { CLIENT_STATUS_MSG } from "@/lib/crm/client-status-model";
import { activeBlockedMessage } from "@/lib/crm/customer-info-model";
import { planCustomerStatus, setCustomerStatus } from "@/lib/crm/customer-status-db";
import { DEFAULT_PROFILE_STATUSES } from "@/lib/crm/customer-catalog-model";

// OGS-169 trên Postgres THẬT với dữ liệu giả — hàm ghi trạng thái chung (setCustomerStatus): Đã hủy bắt buộc lý do (AC4), ghi kèm Trạng thái
// hồ sơ cũ theo ánh xạ ngược (màn cũ hiện đúng — AC5), rời Đã hủy giữ lý do, vào ACTIVE thiếu điều kiện → lỗi kèm danh sách thiếu, CHECK
// của file SQL chặn ghi thẳng Đã hủy không lý do. Chỉ chạy khi có DB thử (đã prisma db push + prisma/sql/2026-12-19-ogs169-clients.sql):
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

async function customer(label: string, legacy = "Pitching") {
  return db.crmCustomer.create({ data: { name: `ZZ ${label} ${TAG}`, spaceId, profileStatusId: statusIds.get(legacy) ?? null, status: "PITCHING" } });
}

type Active = Parameters<typeof setCustomerStatus>[1]["active"];
const NO_ACTIVE: Active = { legalEntity: null, ownerId: null, contactUnknownReason: null };
const set = (customerId: string, request: Parameters<typeof setCustomerStatus>[1]["request"], active: Active = NO_ACTIVE) =>
  db.$transaction((tx) => setCustomerStatus(tx, { customerId, spaceId, request, active, userId }));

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
  ]);

  // Rời Đã hủy → giữ lý do cũ; trạng thái hồ sơ cũ theo ánh xạ ngược.
  await set(c.id, { status: "PAUSED" });
  assert.deepEqual(await read(c.id), { status: "PAUSED", cancelReason: "Khách dừng ngân sách", profileStatus: { name: "Pending" } });
  // Lý do mới khi không ở Đã hủy → lỗi.
  await assert.rejects(set(c.id, { cancelReason: "abc" }), (e: unknown) => e instanceof ActionError && e.message === CLIENT_STATUS_MSG.cancelReasonNotCancelled);
});

test("màn cũ chọn mục Cancel không lý do → chặn; chọn Sign off → ACTIVE (giữ mục Sign off) và áp luật Active", { skip }, async () => {
  const c = await customer("legacy", "Dealing contract");
  await assert.rejects(
    set(c.id, { legacy: { id: statusIds.get("Cancel")!, name: "Cancel" } }),
    (e: unknown) => e instanceof ActionError && e.message === CLIENT_STATUS_MSG.cancelReasonRequired,
  );
  await assert.rejects(
    set(c.id, { legacy: { id: statusIds.get("Sign off")!, name: "Sign off" } }),
    (e: unknown) => e instanceof ActionError && e.message === activeBlockedMessage(["Pháp nhân ký HĐ", "PIC nội bộ", "Đầu mối chính"]),
  );
  await set(c.id, { legacy: { id: statusIds.get("Sign off")!, name: "Sign off" } }, { legalEntity: "Cty A", ownerId: userId, contactUnknownReason: "Chưa chốt" });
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
    planCustomerStatus(tx, { customerId: null, spaceId, current: null, request: {}, active: { legalEntity: null, ownerId: null, contactUnknownReason: null } }),
  );
  assert.deepEqual(plan?.fields, { status: "PITCHING", profileStatusId: statusIds.get("Pitching"), cancelReason: null });
  await assert.rejects(
    db.$transaction((tx) =>
      planCustomerStatus(tx, { customerId: null, spaceId, current: null, request: { status: "CANCELLED" }, active: { legalEntity: null, ownerId: null, contactUnknownReason: null } }),
    ),
    (e: unknown) => e instanceof ActionError && e.message === CLIENT_STATUS_MSG.cancelReasonRequired,
  );
});

test("CHECK của file SQL: ghi thẳng CANCELLED không lý do bị DB chặn", { skip }, async () => {
  const c = await customer("check");
  await assert.rejects(db.crmCustomer.update({ where: { id: c.id }, data: { status: "CANCELLED" } }), /crm_customer_cancel_reason_chk/);
  await assert.rejects(db.crmCustomer.update({ where: { id: c.id }, data: { status: "CANCELLED", cancelReason: "  " } }), /crm_customer_cancel_reason_chk/);
  await assert.rejects(db.crmCustomer.update({ where: { id: c.id }, data: { paymentTerm: -1 } }), /crm_customer_payment_term_chk/);
});
