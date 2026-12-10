import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { dbNameOf, PROD_DB_NAME } from "../../../prisma/db-guard";
import type { HubViewer } from "./hub-model";
import {
  approveMarketUpdate,
  deleteCompanyInfo,
  deleteTemplate,
  getTemplateWithVersions,
  getTraining,
  HubStoreError,
  listCompanyInfo,
  listMarketUpdates,
  listTemplates,
  listTemplateVersions,
  listTraining,
  saveCompanyInfo,
  saveMarketUpdate,
  saveTemplate,
  saveTraining,
} from "./hub-store";

// OGS-34 AC1 / AC2 / AC4 / AC5 / AC6 trên Postgres thật: danh sách, chi tiết, phiên bản, ô tìm, sửa / xoá / duyệt theo id — bản ghi
// Nội bộ cốt lõi với người không có quyền giống hệt "không tồn tại".
// Chỉ chạy khi có DB thử (đã prisma db push):
//   HUB_TEST_DATABASE_URL=postgresql://…/agt_x node --import tsx --test src/lib/company-hub/hub-store.db.test.ts
// Từ chối DB thật (tên bắt đầu bằng "ogs_os"). Dữ liệu thử có tiền tố "ZZTEST-HUB", xoá sau khi chạy.

const URL = process.env.HUB_TEST_DATABASE_URL;
const name = dbNameOf(URL) ?? "";
const skip = !URL ? "không có HUB_TEST_DATABASE_URL" : name.toLowerCase().startsWith(PROD_DB_NAME) ? `DB "${name}" là DB thật` : false;

const P = "ZZTEST-HUB";
let db: PrismaClient;
let ownerId = "";
let ceo: HubViewer;
let staff: HubViewer;
let manager: HubViewer;
const ids: Record<string, string> = {};

const isNotFound = (err: unknown) => err instanceof HubStoreError && err.code === "notFound";

async function cleanup() {
  await db.hubCompanyInfo.deleteMany({ where: { name: { startsWith: P } } });
  await db.hubTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.hubTraining.deleteMany({ where: { topic: { startsWith: P } } });
  await db.hubMarketUpdate.deleteMany({ where: { topic: { startsWith: P } } });
  await db.user.deleteMany({ where: { username: { startsWith: "zztest-hub" } } });
}

before(async () => {
  if (skip) return;
  db = new PrismaClient({ datasourceUrl: URL });
  await cleanup();
  const owner = await db.user.create({ data: { name: `${P} Owner`, username: "zztest-hub-owner", password: "x", role: "DEV" } });
  ownerId = owner.id;
  ceo = { userId: owner.id, canView: true, canManage: true, canViewCore: true };
  manager = { userId: owner.id, canView: true, canManage: true, canViewCore: false };
  staff = { userId: owner.id, canView: true, canManage: false, canViewCore: false };

  const gdoc = "https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrSt/edit";
  ids.infoCore = (await saveCompanyInfo(db, ceo, { kind: "MASTER_QUOTATION", name: `${P} Bảng giá gốc bí mật`, ownerId, url: gdoc, sharingLevel: "CORE_INTERNAL" })).id;
  ids.infoNormal = (await saveCompanyInfo(db, ceo, { kind: "PROFILE", name: `${P} Hồ sơ công ty`, ownerId, url: gdoc })).id;
  ids.tplCore = (await saveTemplate(db, ceo, { name: `${P} Báo giá bí mật`, kind: "QUOTE", serviceGroup: "Live", ownerId, url: gdoc, versionLabel: "v1", sharingLevel: "CORE_INTERNAL" })).id;
  ids.tplNormal = (await saveTemplate(db, ceo, { name: `${P} SOP nhận việc`, kind: "SOP", serviceGroup: "Live", ownerId, url: gdoc, versionLabel: "v1" })).id;
  ids.trCore = (await saveTraining(db, ceo, { topic: `${P} Cách tính giá bí mật`, content: "# x", sharingLevel: "CORE_INTERNAL" })).id;
  ids.trNormal = (await saveTraining(db, ceo, { topic: `${P} Nhập liệu`, content: "# y" })).id;
  ids.mkCore = (await saveMarketUpdate(db, ceo, { issueDate: "2026-12-01", topic: `${P} Tin cốt lõi`, category: "SHOPEE", notionUrl: "https://www.notion.so/a", sharingLevel: "CORE_INTERNAL" })).id;
  ids.mkPending = (await saveMarketUpdate(db, ceo, { issueDate: "2026-12-02", topic: `${P} Phí sàn TikTok`, category: "TIKTOK", notionUrl: "https://ogs.notion.site/b" })).id;
});

after(async () => {
  if (skip) return;
  await cleanup();
  await db.$disconnect();
});

test("AC1: danh sách + ô tìm của người thường không có tên / link bản cốt lõi", { skip }, async () => {
  const blob = JSON.stringify([
    await listCompanyInfo(db, staff),
    await listCompanyInfo(db, staff, "bí mật"),
    await listTemplates(db, staff),
    await listTemplates(db, staff, "Báo giá"),
    await listTraining(db, staff),
    await listTraining(db, staff, "giá"),
    await listMarketUpdates(db, staff),
    await listMarketUpdates(db, staff, "cốt lõi"),
  ]);
  assert.ok(!blob.includes("bí mật"), "lộ tên bản cốt lõi");
  assert.ok(!blob.includes("Tin cốt lõi"));
  for (const id of [ids.infoCore, ids.tplCore, ids.trCore, ids.mkCore]) assert.ok(!blob.includes(id), "lộ id bản cốt lõi");
  assert.ok(blob.includes(`${P} Hồ sơ công ty`) && blob.includes(`${P} SOP nhận việc`) && blob.includes(`${P} Nhập liệu`));
  // Người có quyền cốt lõi thấy đủ.
  assert.equal((await listCompanyInfo(db, ceo, P)).length, 2);
  assert.equal((await listTemplates(db, ceo, "bí mật")).length, 1);
});

test("AC2: biết id bản cốt lõi — chi tiết / phiên bản trả null, sửa / xoá / duyệt báo Không tìm thấy", { skip }, async () => {
  assert.equal(await getTemplateWithVersions(db, staff, ids.tplCore), null);
  assert.equal(await listTemplateVersions(db, staff, ids.tplCore), null);
  assert.equal(await getTraining(db, staff, ids.trCore), null);
  assert.ok(await getTemplateWithVersions(db, ceo, ids.tplCore));
  const gdoc = "https://docs.google.com/document/d/zzz/edit";
  await assert.rejects(saveCompanyInfo(db, manager, { id: ids.infoCore, kind: "OTHER", name: `${P} đè`, ownerId, url: gdoc }), isNotFound);
  await assert.rejects(saveTemplate(db, manager, { id: ids.tplCore, name: `${P} đè`, kind: "SOP", serviceGroup: "x", ownerId, url: gdoc }), isNotFound);
  await assert.rejects(saveTraining(db, manager, { id: ids.trCore, topic: `${P} đè`, content: "x" }), isNotFound);
  await assert.rejects(approveMarketUpdate(db, manager, ids.mkCore), isNotFound);
  await assert.rejects(deleteCompanyInfo(db, manager, ids.infoCore), isNotFound);
  await assert.rejects(deleteTemplate(db, manager, ids.tplCore), isNotFound);
  // Bản cốt lõi còn nguyên.
  assert.equal((await db.hubTemplate.findUnique({ where: { id: ids.tplCore } }))?.name, `${P} Báo giá bí mật`);
  // Người quản lý không có quyền cốt lõi không đặt được mức Nội bộ cốt lõi.
  await assert.rejects(
    saveCompanyInfo(db, manager, { kind: "OTHER", name: `${P} thử`, ownerId, url: gdoc, sharingLevel: "CORE_INTERNAL" }),
    (err: unknown) => err instanceof HubStoreError && err.code === "coreForbidden",
  );
  // Người không quản lý không ghi được.
  await assert.rejects(saveCompanyInfo(db, staff, { kind: "OTHER", name: `${P} thử`, ownerId, url: gdoc }), (err: unknown) => err instanceof HubStoreError && err.code === "forbidden");
});

test("ngoại lệ: hạ bản ghi xuống Nội bộ cốt lõi → người thường mất bản ghi ở lần tải sau", { skip }, async () => {
  assert.ok((await listCompanyInfo(db, staff, P)).some((r) => r.id === ids.infoNormal));
  await saveCompanyInfo(db, ceo, { id: ids.infoNormal, kind: "PROFILE", name: `${P} Hồ sơ công ty`, ownerId, url: "https://docs.google.com/document/d/q/edit", sharingLevel: "CORE_INTERNAL" });
  assert.ok(!(await listCompanyInfo(db, staff, P)).some((r) => r.id === ids.infoNormal));
  await saveCompanyInfo(db, ceo, { id: ids.infoNormal, kind: "PROFILE", name: `${P} Hồ sơ công ty`, ownerId, url: "https://docs.google.com/document/d/q/edit" });
});

test("AC4: đổi link mẫu → thêm 1 dòng phiên bản, bản cũ còn; lưu không đổi link / nhãn → không thêm; xoá mẫu xoá luôn phiên bản", { skip }, async () => {
  const base = { id: ids.tplNormal, name: `${P} SOP nhận việc`, kind: "SOP", serviceGroup: "Live", ownerId, versionLabel: "v1" };
  const v0 = (await listTemplateVersions(db, staff, ids.tplNormal))!;
  assert.equal(v0.length, 1);
  await saveTemplate(db, manager, { ...base, url: "https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrSt/edit", status: "ACTIVE" });
  assert.equal((await listTemplateVersions(db, staff, ids.tplNormal))!.length, 1);
  await saveTemplate(db, manager, { ...base, url: "https://docs.google.com/document/d/NEW2NEW2NEW2NEW2/edit", versionLabel: "v2" });
  const v2 = (await listTemplateVersions(db, staff, ids.tplNormal))!;
  assert.equal(v2.length, 2);
  assert.equal(v2[0].versionLabel, "v2");
  assert.equal(v2[1].url, "https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrSt/edit");
  await deleteTemplate(db, manager, ids.tplNormal);
  assert.equal(await db.hubTemplateVersion.count({ where: { templateId: ids.tplNormal } }), 0);
});

test("AC5: bản Chờ duyệt — người thường không thấy; Duyệt xong thì thấy, đúng nhóm", { skip }, async () => {
  assert.ok(!(await listMarketUpdates(db, staff, P)).some((r) => r.id === ids.mkPending));
  assert.ok((await listMarketUpdates(db, manager, P)).some((r) => r.id === ids.mkPending && r.status === "PENDING"));
  await approveMarketUpdate(db, manager, ids.mkPending);
  const row = (await listMarketUpdates(db, staff, P)).find((r) => r.id === ids.mkPending);
  assert.ok(row);
  assert.equal(row.status, "APPROVED");
  assert.equal(row.category, "TIKTOK");
  assert.equal(row.approvedBy, `${P} Owner`);
});

test("AC6: link khác tên miền vẫn lưu; Market Update thiếu link Notion → lỗi, không lưu", { skip }, async () => {
  const r = await saveCompanyInfo(db, manager, { kind: "LOGO", name: `${P} Logo`, ownerId, url: "https://dropbox.com/logo.png" });
  assert.ok(await db.hubCompanyInfo.findUnique({ where: { id: r.id } }));
  const before = await db.hubMarketUpdate.count({ where: { topic: { startsWith: P } } });
  await assert.rejects(
    saveMarketUpdate(db, manager, { issueDate: "2026-12-03", topic: `${P} Không link`, category: "AI", notionUrl: "https://docs.google.com/x" }),
    (err: unknown) => err instanceof HubStoreError && err.code === "notionRequired",
  );
  assert.equal(await db.hubMarketUpdate.count({ where: { topic: { startsWith: P } } }), before);
});

// Quyền Hub cấp 1 lần (hub-seed.ts): chỉ chạy trên DB thử tạm (tên bắt đầu "agt_") vì bước này xoá / tạo lại 3 dòng quyền Hub.
const seedSkip = skip || (!name.startsWith("agt_") ? `DB "${name}" không phải DB thử tạm (agt_…)` : false);

test("seed: quyền Hub lần đầu → cấp cho vai trò hệ thống đang có; admin gỡ rồi khởi động lại thì không tự thêm", { skip: seedSkip }, async () => {
  const { seedCompanyHub } = await import("./hub-seed");
  const role = (key: string) =>
    db.role.upsert({ where: { key }, create: { key, name: key, isSystem: true }, update: {}, select: { id: true } });
  const [ceoRole, devRole] = [await role("ceo"), await role("dev")];
  await db.permission.deleteMany({ where: { key: { startsWith: "companyHub." } } });
  await seedCompanyHub(db);
  const keysOf = async (roleId: string) =>
    (await db.rolePermission.findMany({ where: { roleId, permission: { key: { startsWith: "companyHub." } } }, select: { permission: { select: { key: true } } } }))
      .map((r) => r.permission.key)
      .sort();
  assert.deepEqual(await keysOf(ceoRole.id), ["companyHub.core.view", "companyHub.manage", "companyHub.view"]);
  assert.deepEqual(await keysOf(devRole.id), ["companyHub.view"]);
  await db.rolePermission.deleteMany({ where: { roleId: devRole.id, permission: { key: "companyHub.view" } } });
  await seedCompanyHub(db);
  assert.deepEqual(await keysOf(devRole.id), []);
});
