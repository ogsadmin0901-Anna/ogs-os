import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { dbNameOf, PROD_DB_NAME } from "../../../prisma/db-guard";
import type { HubViewer } from "./hub-model";
import {
  approveMarketUpdate,
  countHubGroups,
  deleteCompanyInfo,
  deleteTemplate,
  createPendingHubFile,
  getCompanyInfo,
  getHubFileForViewer,
  getMarketUpdate,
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
  await db.hubFile.deleteMany({ where: { fileKey: { startsWith: "company-hub/" }, uploadedBy: { username: { startsWith: "zztest-hub" } } } });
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
  ceo = { userId: owner.id, canView: true, canManage: true, canViewCore: true, canDelete: true };
  manager = { userId: owner.id, canView: true, canManage: true, canViewCore: false, canDelete: true };
  staff = { userId: owner.id, canView: true, canManage: false, canViewCore: false, canDelete: false };

  const gdoc = "https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrSt/edit";
  ids.infoCore = (await saveCompanyInfo(db, ceo, { groupKey: "company_profile", department: "people", kind: "MASTER_QUOTATION", name: `${P} Bảng giá gốc bí mật`, ownerId, links: [{ url: gdoc }], sharingLevel: "CORE_INTERNAL" })).id;
  ids.infoNormal = (await saveCompanyInfo(db, ceo, { groupKey: "company_profile", department: "people", kind: "PROFILE", name: `${P} Hồ sơ công ty`, ownerId, links: [{ url: gdoc }] })).id;
  ids.tplCore = (await saveTemplate(db, ceo, { groupKey: "quote_contract", name: `${P} Báo giá bí mật`, kind: "QUOTE", serviceGroup: "Live", ownerId, links: [{ url: gdoc }], versionLabel: "v1", sharingLevel: "CORE_INTERNAL" })).id;
  ids.tplNormal = (await saveTemplate(db, ceo, { groupKey: "sop_ops", name: `${P} SOP nhận việc`, kind: "SOP", serviceGroup: "Live", ownerId, links: [{ url: gdoc }], versionLabel: "v1" })).id;
  ids.trCore = (await saveTraining(db, ceo, { groupKey: "reference", topic: `${P} Cách tính giá bí mật`, content: "# x", sharingLevel: "CORE_INTERNAL" })).id;
  ids.trNormal = (await saveTraining(db, ceo, { groupKey: "reference", topic: `${P} Nhập liệu`, content: "# y" })).id;
  ids.mkCore = (await saveMarketUpdate(db, ceo, { groupKey: "shopee", department: "commercial", issueDate: "2026-12-01", topic: `${P} Tin cốt lõi`, category: "SHOPEE", links: [{ url: "https://www.notion.so/a" }], sharingLevel: "CORE_INTERNAL" })).id;
  ids.mkPending = (await saveMarketUpdate(db, ceo, { groupKey: "tiktok", department: "commercial", issueDate: "2026-12-02", topic: `${P} Phí sàn TikTok`, category: "TIKTOK", links: [{ url: "https://ogs.notion.site/b" }] })).id;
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

test("OGS-207 AC1: lọc + đếm chip theo quyền — bản Chờ duyệt / Nội bộ cốt lõi không hiện, không được đếm (3 vai trò)", { skip }, async () => {
  const f = { q: P, dept: "commercial" as const };
  const chip = (c: Awaited<ReturnType<typeof countHubGroups>>, key: string) => c.groups.find((g) => g.key === key)?.count;
  // Nhân viên: không thấy bản cốt lõi (Shopee) lẫn bản Chờ duyệt (TikTok).
  assert.deepEqual(await listMarketUpdates(db, staff, f), []);
  const s = await countHubGroups(db, staff, "market", f);
  assert.equal(s.total, 0);
  assert.equal(chip(s, "shopee"), 0);
  assert.equal(chip(s, "tiktok"), 0);
  // Quản lý không có quyền cốt lõi: thấy bản Chờ duyệt, không thấy bản cốt lõi.
  assert.deepEqual((await listMarketUpdates(db, manager, f)).map((r) => r.id), [ids.mkPending]);
  const m = await countHubGroups(db, manager, "market", f);
  assert.equal(m.total, 1);
  assert.equal(chip(m, "tiktok"), 1);
  assert.equal(chip(m, "shopee"), 0);
  // CEO: thấy cả 2; bấm chip Shopee → số dòng = số trên chip.
  const c = await countHubGroups(db, ceo, "market", { ...f, group: "shopee" });
  assert.equal(c.total, 2);
  assert.equal((await listMarketUpdates(db, ceo, { ...f, group: "shopee" })).length, chip(c, "shopee"));
  // Company Info lọc Bộ phận People: người thường chỉ đếm bản thường.
  const info = await countHubGroups(db, staff, "info", { q: P, dept: "people" });
  assert.equal(info.total, 1);
  assert.equal(chip(info, "company_profile"), 1);
  assert.equal((await countHubGroups(db, ceo, "info", { q: P, dept: "people" })).total, 2);
  // Lọc theo ngày sửa (hôm nay, giờ VN) vẫn ra bản vừa tạo; ngày Từ > Đến → bỏ lọc ngày.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
  assert.equal((await listTraining(db, ceo, { q: P, from: today, to: today })).length, 2);
  assert.equal((await listTraining(db, ceo, { q: P, from: "2999-01-02", to: "2999-01-01" })).length, 2);
  assert.equal((await listTraining(db, ceo, { q: P, from: "2999-01-01" })).length, 0);
});

test("AC2: biết id bản cốt lõi — chi tiết / phiên bản trả null, sửa / xoá / duyệt báo Không tìm thấy", { skip }, async () => {
  assert.equal(await getTemplateWithVersions(db, staff, ids.tplCore), null);
  assert.equal(await listTemplateVersions(db, staff, ids.tplCore), null);
  assert.equal(await getTraining(db, staff, ids.trCore), null);
  assert.ok(await getTemplateWithVersions(db, ceo, ids.tplCore));
  const gdoc = "https://docs.google.com/document/d/zzz/edit";
  await assert.rejects(saveCompanyInfo(db, manager, { groupKey: "brand", id: ids.infoCore, kind: "OTHER", name: `${P} đè`, ownerId, links: [{ url: gdoc }] }), isNotFound);
  await assert.rejects(saveTemplate(db, manager, { groupKey: "sop_ops", id: ids.tplCore, name: `${P} đè`, kind: "SOP", serviceGroup: "x", ownerId, links: [{ url: gdoc }] }), isNotFound);
  await assert.rejects(saveTraining(db, manager, { groupKey: "reference", id: ids.trCore, topic: `${P} đè`, content: "x" }), isNotFound);
  await assert.rejects(approveMarketUpdate(db, manager, ids.mkCore), isNotFound);
  await assert.rejects(deleteCompanyInfo(db, manager, ids.infoCore), isNotFound);
  await assert.rejects(deleteTemplate(db, manager, ids.tplCore), isNotFound);
  // Bản cốt lõi còn nguyên.
  assert.equal((await db.hubTemplate.findUnique({ where: { id: ids.tplCore } }))?.name, `${P} Báo giá bí mật`);
  // Người quản lý không có quyền cốt lõi không đặt được mức Nội bộ cốt lõi.
  await assert.rejects(
    saveCompanyInfo(db, manager, { groupKey: "brand", kind: "OTHER", name: `${P} thử`, ownerId, links: [{ url: gdoc }], sharingLevel: "CORE_INTERNAL" }),
    (err: unknown) => err instanceof HubStoreError && err.code === "coreForbidden",
  );
  // Người không quản lý không ghi được.
  await assert.rejects(saveCompanyInfo(db, staff, { groupKey: "brand", kind: "OTHER", name: `${P} thử`, ownerId, links: [{ url: gdoc }] }), (err: unknown) => err instanceof HubStoreError && err.code === "forbidden");
});

test("ngoại lệ: hạ bản ghi xuống Nội bộ cốt lõi → người thường mất bản ghi ở lần tải sau", { skip }, async () => {
  assert.ok((await listCompanyInfo(db, staff, P)).some((r) => r.id === ids.infoNormal));
  await saveCompanyInfo(db, ceo, { groupKey: "brand", id: ids.infoNormal, kind: "PROFILE", name: `${P} Hồ sơ công ty`, ownerId, links: [{ url: "https://docs.google.com/document/d/q/edit" }], sharingLevel: "CORE_INTERNAL" });
  assert.ok(!(await listCompanyInfo(db, staff, P)).some((r) => r.id === ids.infoNormal));
  await saveCompanyInfo(db, ceo, { groupKey: "brand", id: ids.infoNormal, kind: "PROFILE", name: `${P} Hồ sơ công ty`, ownerId, links: [{ url: "https://docs.google.com/document/d/q/edit" }] });
});

test("AC4: đổi link mẫu → thêm 1 dòng phiên bản, bản cũ còn; lưu không đổi link / nhãn → không thêm; xoá mẫu xoá luôn phiên bản", { skip }, async () => {
  const base = { id: ids.tplNormal, name: `${P} SOP nhận việc`, kind: "SOP", serviceGroup: "Live", ownerId, versionLabel: "v1" };
  const v0 = (await listTemplateVersions(db, staff, ids.tplNormal))!;
  assert.equal(v0.length, 1);
  await saveTemplate(db, manager, { groupKey: "sop_ops", ...base, links: [{ url: "https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrSt/edit" }], status: "ACTIVE" });
  assert.equal((await listTemplateVersions(db, staff, ids.tplNormal))!.length, 1);
  await saveTemplate(db, manager, { groupKey: "sop_ops", ...base, links: [{ url: "https://docs.google.com/document/d/NEW2NEW2NEW2NEW2/edit" }], versionLabel: "v2" });
  const v2 = (await listTemplateVersions(db, staff, ids.tplNormal))!;
  assert.equal(v2.length, 2);
  assert.equal(v2[0].versionLabel, "v2");
  assert.equal(v2[1].url, "https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrSt/edit");
  // OGS-99: thêm link phụ (link chính giữ nguyên) → không thêm phiên bản; link chính = link đầu.
  await saveTemplate(db, manager, { groupKey: "sop_ops", ...base, links: [{ url: "https://docs.google.com/document/d/NEW2NEW2NEW2NEW2/edit" }, { url: "https://example.com/huong-dan" }], versionLabel: "v2" });
  assert.equal((await listTemplateVersions(db, staff, ids.tplNormal))!.length, 2);
  assert.equal((await db.hubTemplate.findUnique({ where: { id: ids.tplNormal } }))?.url, "https://docs.google.com/document/d/NEW2NEW2NEW2NEW2/edit");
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

test("OGS-99 AC1: bản tin có nội dung + link Drive + file → đọc được; link đầu ghi vào cột cũ; thiếu cả 3 / link sai → lỗi, không lưu", { skip }, async () => {
  const drive = "https://drive.google.com/drive/folders/1FAKE";
  const key = `company-hub/${ownerId}/1700000000000-${"a".repeat(32)}-ban-tin.pdf`;
  await createPendingHubFile(db, manager, { key, fileName: "Bản tin.pdf", fileSize: 1234, mimeType: "application/pdf" });
  const r = await saveMarketUpdate(db, manager, {
    groupKey: "others",
    issueDate: "2026-12-03",
    topic: `${P} Bản tin Drive`,
    category: "AI",
    content: "<p>Shopee <strong>tăng phí</strong></p>",
    links: [{ url: drive, label: "Thư mục Drive" }, { url: "https://www.notion.so/ogs/x" }],
    newFileKeys: [key],
  });
  const row = await getMarketUpdate(db, manager, r.id);
  assert.ok(row);
  assert.equal(row.content, "<p>Shopee <strong>tăng phí</strong></p>");
  assert.deepEqual(row.links.map((l) => l.url), [drive, "https://www.notion.so/ogs/x"]);
  assert.equal(row.files.length, 1);
  assert.equal(row.files[0].fileName, "Bản tin.pdf");
  assert.ok(!JSON.stringify(row).includes(key), "lộ khoá R2 xuống trình duyệt");
  assert.equal((await db.hubMarketUpdate.findUnique({ where: { id: r.id } }))?.notionUrl, drive);
  // Chờ duyệt: người thường không thấy bản tin, không tải được file.
  assert.equal(await getMarketUpdate(db, staff, r.id), null);
  assert.equal(await getHubFileForViewer(db, staff, row.files[0].id), null);
  assert.equal((await getHubFileForViewer(db, manager, row.files[0].id))?.fileKey, key);
  await approveMarketUpdate(db, manager, r.id);
  assert.equal((await getHubFileForViewer(db, staff, row.files[0].id))?.fileKey, key);
  // Bỏ file khi sửa → trả khoá để xoá R2; file đã bỏ không còn tải được.
  const edited = await saveMarketUpdate(db, manager, { groupKey: "others", id: r.id, issueDate: "2026-12-03", topic: `${P} Bản tin Drive`, category: "AI", links: [{ url: drive }], fileIds: [] });
  assert.deepEqual(edited.removedKeys, [key]);
  assert.equal(await getHubFileForViewer(db, staff, row.files[0].id), null);
  assert.equal((await getMarketUpdate(db, staff, r.id))?.status, "APPROVED");

  const before = await db.hubMarketUpdate.count({ where: { topic: { startsWith: P } } });
  const code = (c: string) => (err: unknown) => err instanceof HubStoreError && err.code === c;
  await assert.rejects(saveMarketUpdate(db, manager, { groupKey: "others", issueDate: "2026-12-03", topic: `${P} Trống`, category: "AI" }), code("bodyRequired"));
  await assert.rejects(saveMarketUpdate(db, manager, { groupKey: "others", issueDate: "2026-12-03", topic: `${P} Link sai`, category: "AI", links: [{ url: "drive.google.com/x" }] }), code("linkInvalid"));
  // File của người khác / không tồn tại → không gắn được.
  await assert.rejects(saveMarketUpdate(db, manager, { groupKey: "others", issueDate: "2026-12-03", topic: `${P} File lạ`, category: "AI", newFileKeys: ["company-hub/x/1-b-c.pdf"] }), code("fileInvalid"));
  assert.equal(await db.hubMarketUpdate.count({ where: { topic: { startsWith: P } } }), before);
});

test("OGS-99: xoá dòng → file xoá theo (trả khoá R2), không còn tải được", { skip }, async () => {
  const key = `company-hub/${ownerId}/1700000000001-${"b".repeat(32)}-logo.png`;
  await createPendingHubFile(db, manager, { key, fileName: "logo.png", fileSize: 10, mimeType: "image/png" });
  const r = await saveCompanyInfo(db, manager, { groupKey: "brand", kind: "LOGO", name: `${P} Logo`, ownerId, newFileKeys: [key] });
  const fileId = (await getCompanyInfo(db, staff, r.id))!.files[0].id;
  assert.ok(await getHubFileForViewer(db, staff, fileId));
  assert.deepEqual((await deleteCompanyInfo(db, manager, r.id)).removedKeys, [key]);
  assert.equal(await getHubFileForViewer(db, staff, fileId), null);
  assert.equal(await db.hubFile.count({ where: { fileKey: key } }), 0);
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
