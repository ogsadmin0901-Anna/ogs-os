import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";
import { describeDb } from "../prisma/db-guard";
import { fakeFinanceSeedRefusal } from "../src/lib/finance/fake-seed-guard";
import { fakeDraftFiles } from "../src/lib/crm/proposal-draft-fake";
import { deliverDraftFiles, latestDraftRequest } from "../src/lib/crm/proposal-draft-store";

/**
 * Dữ liệu DRAFT GIẢ cho khối "Bản DRAFT" của tab Brief đề xuất (OGS-200 — AG-07 chưa nối vào OS). Với MỖI brief đang "Agent đang soạn":
 * thêm 1 Báo giá (link docs.google.com/spreadsheets giả, dòng kiểm "giá giữ nguyên theo Master Quotation") + 1 Deck (link
 * docs.google.com/presentation giả) cho round hiện tại của yêu cầu mới nhất, rồi chuyển brief sang "Đã có DRAFT".
 *
 *   node --import tsx scripts/seed-proposal-draft-fake.ts --confirm-fake-db
 *
 * Chỉ dev / test: bắt buộc cờ --confirm-fake-db; từ chối khi NODE_ENV=production hoặc DB là ogs_os (src/lib/finance/fake-seed-guard.ts).
 * Không có brief nào đang soạn → không làm gì. DB: DATABASE_URL từ môi trường / .env.local / .env.
 */

config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

const refusal = fakeFinanceSeedRefusal(process.argv.slice(2), process.env);
if (refusal) {
  console.error(`❌ seed-proposal-draft-fake: từ chối — ${refusal}.`);
  process.exit(1);
}

const db = new PrismaClient();

async function main() {
  console.log(`DB: ${describeDb(process.env.DATABASE_URL)}`);
  const briefs = await db.brandBrief.findMany({ where: { status: "AGENT_DANG_SOAN" }, select: { id: true, brand: { select: { name: true } } } });
  if (briefs.length === 0) {
    console.log("Không có brief nào đang “Agent đang soạn” — bấm Soạn ở tab Brief đề xuất trước.");
    return;
  }
  for (const b of briefs) {
    const request = await latestDraftRequest(db, b.id);
    if (!request) {
      console.warn(`⚠️  ${b.brand.name}: brief đang soạn nhưng chưa có yêu cầu — bỏ qua.`);
      continue;
    }
    const out = await deliverDraftFiles(db, { briefId: b.id, files: fakeDraftFiles({ brandName: b.brand.name, requestId: request.id, round: request.round }) });
    console.log(`✅ ${b.brand.name}: vòng ${out.round} — thêm ${out.fileIds.length} file DRAFT, brief → Đã có DRAFT.`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
