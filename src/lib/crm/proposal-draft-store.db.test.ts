import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { dbNameOf, PROD_DB_NAME } from "../../../prisma/db-guard";
import { BriefError } from "./brand-brief-model";
import { fakeDraftFiles } from "./proposal-draft-fake";
import { deliverDraftFiles, draftFileToQuote, reviseDraft, scoreDraftFile, startDraft } from "./proposal-draft-store";
import { QuoteError } from "../quotes/quote-model";
import { createFirstQuote, createNextVersion, stepQuote } from "../quotes/quote-store";

// OGS-200 trên Postgres THẬT với dữ liệu giả: chuyển trạng thái brief + 409 (kể cả GỌI SONG SONG), DRAFT về (script giả), chấm lại ghi đè,
// Đưa vào Báo giá (v1 / v2 giữ link + ngày, v2 → Đã thay thế, v3 Nháp; gọi 2 lần / song song chỉ tạo 1 phiên bản; chưa có báo giá → v1;
// bản mới nhất Khách xác nhận → 409). Chỉ chạy khi có DB thử (đã prisma db push + các file prisma/sql):
//   PROPOSAL_DRAFT_TEST_DATABASE_URL=postgresql://…/agt_x node --import tsx --test src/lib/crm/proposal-draft-store.db.test.ts
// Từ chối DB thật (tên bắt đầu bằng "ogs_os"). Dữ liệu thử mang hậu tố riêng, xoá sau khi chạy.

const URL = process.env.PROPOSAL_DRAFT_TEST_DATABASE_URL;
const name = dbNameOf(URL) ?? "";
const skip = !URL ? "không có PROPOSAL_DRAFT_TEST_DATABASE_URL" : name.toLowerCase().startsWith(PROD_DB_NAME) ? `DB "${name}" là DB thật` : false;

const db = skip ? (null as unknown as PrismaClient) : new PrismaClient({ datasourceUrl: URL });
const TAG = `${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
const ids = { users: [] as string[], spaces: [] as string[] };
let managerId = "";
let ceoId = "";
let crmSpaceId = "";

const statusOf = (err: unknown) => (err instanceof BriefError || err instanceof QuoteError ? err.httpStatus : null);
const file = (n: number) => `https://drive.example.test/bao-gia-${n}.xlsx`;

before(async () => {
  if (skip) return;
  const mk = async (label: string) => {
    const u = await db.user.create({ data: { name: `ZZTEST ${label} ${TAG}`, username: `zztest-draft-${label}-${TAG}`.toLowerCase(), password: "x" } });
    ids.users.push(u.id);
    return u.id;
  };
  managerId = await mk("manager");
  ceoId = await mk("ceo");
  const crm = await db.space.create({ data: { name: `ZZTEST CRM draft ${TAG}`, key: `D${TAG}`.slice(0, 10), type: "CRM" } });
  crmSpaceId = crm.id;
  ids.spaces.push(crm.id);
  await db.crmProfileStatus.create({ data: { spaceId: crmSpaceId, name: "Pitching", order: 0 } });
});

after(async () => {
  if (skip) return;
  await db.crmCustomer.deleteMany({ where: { spaceId: { in: ids.spaces } } });
  await db.space.deleteMany({ where: { id: { in: ids.spaces } } });
  await db.customerChangeLog.deleteMany({ where: { userId: { in: ids.users } } });
  await db.user.deleteMany({ where: { id: { in: ids.users } } });
  await db.$disconnect();
});

/** Khách + Nhãn + brief ở trạng thái `status` (đủ ô bắt buộc hay không không quan trọng ở kho ghi — máy chủ kiểm trước). */
async function makeBrief(label: string, status: "DU_THONG_TIN" | "DANG_DIEN" = "DU_THONG_TIN") {
  const pitching = await db.crmProfileStatus.findFirstOrThrow({ where: { spaceId: crmSpaceId, name: "Pitching" } });
  const customer = await db.crmCustomer.create({ data: { name: `ZZTEST Draft ${label} ${TAG}`, spaceId: crmSpaceId, profileStatusId: pitching.id } });
  const brand = await db.customerBrand.create({ data: { customerId: customer.id, name: `Nhãn ${label}` } });
  const brief = await db.brandBrief.create({ data: { brandId: brand.id, status, updatedById: managerId } });
  return { customer, brand, brief };
}

async function briefRow(id: string) {
  return db.brandBrief.findUniqueOrThrow({ where: { id }, select: { status: true, updatedAt: true } });
}

/** Brief → Đã có DRAFT với 1 Báo giá + 1 Deck (như script giả). */
async function withDraft(label: string) {
  const made = await makeBrief(label);
  const req = await startDraft(db, { briefId: made.brief.id, briefUpdatedAt: made.brief.updatedAt, userId: managerId });
  const out = await deliverDraftFiles(db, { briefId: made.brief.id, files: fakeDraftFiles({ brandName: made.brand.name, requestId: req.id, round: req.round }) });
  return { ...made, requestId: req.id, quotationId: out.fileIds[0], deckId: out.fileIds[1] };
}

test("Soạn: tạo yêu cầu round 1, brief → Agent đang soạn, giữ updated_at; bấm lại → 409; brief vừa lưu sau lúc kiểm → 409", { skip }, async () => {
  const { brief } = await makeBrief("start");
  const req = await startDraft(db, { briefId: brief.id, briefUpdatedAt: brief.updatedAt, userId: managerId });
  assert.equal(req.round, 1);
  const now = await briefRow(brief.id);
  assert.equal(now.status, "AGENT_DANG_SOAN");
  assert.equal(now.updatedAt.getTime(), brief.updatedAt.getTime(), "Lưu lần cuối của brief không đổi");
  await assert.rejects(startDraft(db, { briefId: brief.id, briefUpdatedAt: brief.updatedAt, userId: managerId }), (err) => statusOf(err) === 409 && (err as Error).message === "Agent đang soạn, chờ xong rồi thử lại");
  assert.equal(await db.proposalDraftRequest.count({ where: { briefId: brief.id } }), 1);

  const other = await makeBrief("stale");
  await db.brandBrief.update({ where: { id: other.brief.id }, data: { fields: { A04: "sửa sau lúc kiểm" } } });
  await assert.rejects(startDraft(db, { briefId: other.brief.id, briefUpdatedAt: other.brief.updatedAt, userId: managerId }), (err) => statusOf(err) === 409);
  assert.equal(await db.proposalDraftRequest.count({ where: { briefId: other.brief.id } }), 0, "không tạo yêu cầu");
});

test("Soạn: 2 người bấm cùng lúc → đúng 1 yêu cầu, lượt sau 409", { skip }, async () => {
  const { brief } = await makeBrief("race");
  const results = await Promise.allSettled([managerId, ceoId].map((userId) => startDraft(db, { briefId: brief.id, briefUpdatedAt: brief.updatedAt, userId })));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
  assert.equal(statusOf(failed.reason), 409);
  assert.equal(await db.proposalDraftRequest.count({ where: { briefId: brief.id } }), 1);
});

test("DRAFT về (script giả): 1 Báo giá có dòng kiểm giá + 1 Deck cho round hiện tại, brief → Đã có DRAFT; brief không đang soạn → 409", { skip }, async () => {
  const { brief, requestId } = await withDraft("deliver");
  const files = await db.proposalDraftFile.findMany({ where: { requestId }, orderBy: { kind: "asc" } });
  assert.deepEqual(files.map((f) => [f.kind, f.round]), [["QUOTATION", 1], ["PROPOSAL", 1]]);
  assert.equal(files[0].priceCheckNote, "giá giữ nguyên theo Master Quotation");
  assert.match(files[0].url, /docs\.google\.com\/spreadsheets/);
  assert.match(files[1].url, /docs\.google\.com\/presentation/);
  assert.equal((await briefRow(brief.id)).status, "DA_CO_DRAFT");
  await assert.rejects(deliverDraftFiles(db, { briefId: brief.id, files: [] }), (err) => statusOf(err) === 409);
});

test("Yêu cầu sửa: cùng yêu cầu, round + 1, lưu ghi chú, brief → Agent đang soạn; gọi lại khi đang soạn → 409", { skip }, async () => {
  const { brief, requestId } = await withDraft("revise");
  const before = await briefRow(brief.id);
  const out = await reviseDraft(db, { briefId: brief.id, briefUpdatedAt: before.updatedAt, note: "tăng số buổi live" });
  assert.deepEqual(out, { id: requestId, round: 2 });
  const req = await db.proposalDraftRequest.findUniqueOrThrow({ where: { id: requestId } });
  assert.equal(req.revisionNote, "tăng số buổi live");
  assert.equal((await briefRow(brief.id)).status, "AGENT_DANG_SOAN");
  await assert.rejects(reviseDraft(db, { briefId: brief.id, briefUpdatedAt: before.updatedAt, note: "lần 2" }), (err) => statusOf(err) === 409);
  assert.equal((await db.proposalDraftRequest.findUniqueOrThrow({ where: { id: requestId } })).round, 2, "không tăng thêm");
  // Soạn lại từ Đã có DRAFT → yêu cầu MỚI round 1 (dữ liệu cũ giữ nguyên).
  await deliverDraftFiles(db, { briefId: brief.id, files: [] });
  const again = await briefRow(brief.id);
  const fresh = await startDraft(db, { briefId: brief.id, briefUpdatedAt: again.updatedAt, userId: ceoId });
  assert.notEqual(fresh.id, requestId);
  assert.equal(fresh.round, 1);
  assert.equal(await db.proposalDraftRequest.count({ where: { briefId: brief.id } }), 2);
});

test("chấm lại ghi đè: Có sửa → Sai còn đúng 1 dòng, điểm WRONG, người chấm mới nhất", { skip }, async () => {
  const { quotationId } = await withDraft("score");
  await scoreDraftFile(db, { fileId: quotationId, score: "EDITED", userId: managerId });
  await scoreDraftFile(db, { fileId: quotationId, score: "WRONG", userId: ceoId });
  const rows = await db.agentScore.findMany({ where: { draftFileId: quotationId } });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].score, "WRONG");
  assert.equal(rows[0].scoredById, ceoId);
  assert.equal(rows[0].agentCode, "AG-07");
});

test("Đưa vào Báo giá: v1 (Đã thay thế) + v2 (Nháp) → v3 Nháp với link DRAFT; v1, v2 giữ link + ngày; bấm lại → 409", { skip }, async () => {
  const { customer, brand, quotationId } = await withDraft("toquote");
  const ref = { id: brand.id, customerId: customer.id, name: brand.name };
  const v1 = await createFirstQuote(db, { brand: ref, fileUrl: file(1), userId: managerId });
  const v2 = await createNextVersion(db, { quoteId: v1.id, fileUrl: file(2), userId: managerId });
  const before = await db.quote.findMany({ where: { brandId: brand.id }, orderBy: { version: "asc" } });
  const url = (await db.proposalDraftFile.findUniqueOrThrow({ where: { id: quotationId } })).url;

  const v3 = await draftFileToQuote(db, { fileId: quotationId, brand: ref, fileUrl: url, userId: ceoId });
  assert.equal(v3.version, 3);
  assert.equal(v3.status, "DRAFT");
  assert.equal(v3.fileUrl, url);
  const rows = await db.quote.findMany({ where: { brandId: brand.id }, orderBy: { version: "asc" } });
  assert.equal(rows.length, 3);
  assert.equal(rows[0].status, "SUPERSEDED", "v1 không đổi gì");
  assert.equal(rows[1].status, "SUPERSEDED", "v2 → Đã thay thế theo luật OGS-176");
  for (const i of [0, 1]) {
    assert.equal(rows[i].fileUrl, before[i].fileUrl, `v${i + 1} giữ link`);
    assert.equal(rows[i].createdAt.getTime(), before[i].createdAt.getTime(), `v${i + 1} giữ ngày tạo`);
  }
  assert.equal(rows[1].id, v2.id);
  assert.equal((await db.proposalDraftFile.findUniqueOrThrow({ where: { id: quotationId } })).quoteId, v3.id);

  await assert.rejects(
    draftFileToQuote(db, { fileId: quotationId, brand: ref, fileUrl: url, userId: ceoId }),
    (err) => statusOf(err) === 409 && (err as Error).message === "File này đã tạo phiên bản v3",
  );
  assert.equal(await db.quote.count({ where: { brandId: brand.id } }), 3, "không tạo thêm");
});

test("Đưa vào Báo giá gọi song song → chỉ 1 phiên bản; Nhãn chưa có báo giá → v1", { skip }, async () => {
  const { customer, brand, quotationId } = await withDraft("toquote-race");
  const ref = { id: brand.id, customerId: customer.id, name: brand.name };
  const results = await Promise.allSettled([managerId, ceoId].map((userId) => draftFileToQuote(db, { fileId: quotationId, brand: ref, fileUrl: file(9), userId })));
  const ok = results.filter((r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof draftFileToQuote>>> => r.status === "fulfilled");
  assert.equal(ok.length, 1);
  assert.equal(ok[0].value.version, 1, "chưa có báo giá → v1");
  const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
  assert.equal(statusOf(failed.reason), 409);
  assert.equal(await db.quote.count({ where: { brandId: brand.id } }), 1);
});

test("Đưa vào Báo giá: bản mới nhất Khách xác nhận → 409 câu cũ, file không ghi quote_id; xoá phiên bản → quote_id về null", { skip }, async () => {
  const { customer, brand, quotationId } = await withDraft("toquote-confirmed");
  const ref = { id: brand.id, customerId: customer.id, name: brand.name };
  const v1 = await createFirstQuote(db, { brand: ref, fileUrl: file(1), userId: managerId });
  for (const action of ["submit", "mgr-approve", "ceo-approve", "send"] as const) await stepQuote(db, { quoteId: v1.id, action, userId: ceoId });
  await db.quote.update({ where: { id: v1.id }, data: { status: "CONFIRMED" } });
  await assert.rejects(
    draftFileToQuote(db, { fileId: quotationId, brand: ref, fileUrl: file(9), userId: ceoId }),
    (err) => statusOf(err) === 409 && (err as Error).message === "Khách đã xác nhận báo giá này — không tạo phiên bản mới được",
  );
  assert.equal((await db.proposalDraftFile.findUniqueOrThrow({ where: { id: quotationId } })).quoteId, null);

  const other = await withDraft("toquote-delete");
  const created = await draftFileToQuote(db, { fileId: other.quotationId, brand: { id: other.brand.id, customerId: other.customer.id, name: other.brand.name }, fileUrl: file(3), userId: ceoId });
  await db.quote.delete({ where: { id: created.id } });
  assert.equal((await db.proposalDraftFile.findUniqueOrThrow({ where: { id: other.quotationId } })).quoteId, null, "onDelete SetNull");
});

test("xoá Nhãn → brief, yêu cầu, file, điểm xoá theo Cascade", { skip }, async () => {
  const { brand, requestId, quotationId } = await withDraft("cascade");
  await scoreDraftFile(db, { fileId: quotationId, score: "USED_AS_IS", userId: managerId });
  await db.customerBrand.delete({ where: { id: brand.id } });
  assert.equal(await db.proposalDraftRequest.count({ where: { id: requestId } }), 0);
  assert.equal(await db.proposalDraftFile.count({ where: { requestId } }), 0);
  assert.equal(await db.agentScore.count({ where: { draftFileId: quotationId } }), 0);
});
