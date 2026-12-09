import { config } from "dotenv";
import { PrismaClient, type Prisma } from "@prisma/client";
import { describeDb } from "../prisma/db-guard";
import { fakeFinanceSeedRefusal } from "../src/lib/finance/fake-seed-guard";
import { nextCustomerCode } from "../src/lib/crm/codes";
import { formatProjectCode, projectCodeNumber } from "../src/lib/projects/project-code-model";
import { seedCommerce } from "../src/lib/commerce/commerce-seed";
import { seedProcessTemplates } from "../src/lib/process-templates/seed";
import { emptyDetails, parseOpsInput } from "../src/lib/commerce/commerce-ops-model";
import type { CommerceOpsType } from "../src/lib/commerce/commerce-catalog";

/**
 * Dữ liệu GIẢ cho Commerce Operations (OGS-80 AC7) — 1 hồ sơ mỗi tab (E-commerce, Social / DTC, Cross-border) gắn 1 khách giả (CUS)
 * + 1 dự án giả (PRJ), PIC = admin đầu tiên. Nạp luôn quyền commerce.* và 3 mẫu checklist. Tên có chữ "giả" — nhìn là biết giả.
 *
 *   node --import tsx scripts/seed-commerce-fake.ts --confirm-fake-db
 *
 * Bắt buộc cờ --confirm-fake-db; từ chối khi NODE_ENV=production hoặc DB là ogs_os (dùng chung chốt chặn fake-seed-guard.ts).
 * Chạy lại không tạo trùng (tìm theo tên). Khách giả KHÔNG gắn dự án giả (spec mục 12: không bắt buộc) — "Áp checklist" vẫn chạy được.
 * Muốn thử Áp checklist: tạo 1 Epic trong "Dự án giả Commerce" trước (dự án chưa có Epic thì hộp thoại khoá nút — luật OGS-67).
 */

config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

const refusal = fakeFinanceSeedRefusal(process.argv.slice(2), process.env);
if (refusal) {
  console.error(`❌ seed-commerce-fake: từ chối — ${refusal}.`);
  process.exit(1);
}

const db = new PrismaClient();
type Tx = Prisma.TransactionClient;

const CUSTOMER_NAME = "Khách giả Commerce";
const PROJECT_NAME = "Dự án giả Commerce";

async function ensureCustomer(tx: Tx, createdById: string | null): Promise<string> {
  const space = await tx.space.findFirst({ where: { type: "CRM" }, select: { id: true }, orderBy: { createdAt: "asc" } });
  if (!space) throw new Error("Chưa có space CRM — tạo 1 space CRM trước khi chạy dữ liệu giả.");
  const found = await tx.crmCustomer.findFirst({ where: { spaceId: space.id, name: CUSTOMER_NAME }, select: { id: true } });
  if (found) return found.id;
  const code = await nextCustomerCode(tx, space.id);
  const row = await tx.crmCustomer.create({
    data: { spaceId: space.id, name: CUSTOMER_NAME, normalizedName: CUSTOMER_NAME.toLowerCase(), code, ownerId: createdById, notes: "Dữ liệu giả Commerce" },
    select: { id: true },
  });
  return row.id;
}

async function ensureProject(tx: Tx, ownerId: string | null): Promise<string> {
  const space = await tx.space.findFirst({ where: { type: "SCRUM" }, select: { id: true }, orderBy: { createdAt: "asc" } });
  if (!space) throw new Error("Chưa có space Scrum — tạo 1 space Scrum trước khi chạy dữ liệu giả.");
  const found = await tx.spaceProject.findFirst({ where: { spaceId: space.id, name: PROJECT_NAME }, select: { id: true } });
  if (found) return found.id;
  // Dữ liệu giả: lấy số PRJ lớn nhất của space + 1 (nextProjectCode là server-only; nó tự bỏ qua số đã dùng).
  const codes = await tx.spaceProject.findMany({ where: { spaceId: space.id, projectCode: { startsWith: "PRJ" } }, select: { projectCode: true } });
  const max = Math.max(0, ...codes.map((c) => projectCodeNumber(c.projectCode) ?? 0));
  const row = await tx.spaceProject.create({
    data: { spaceId: space.id, name: PROJECT_NAME, projectCode: formatProjectCode(max + 1), createdById: ownerId, ownerId, goalNote: "Dữ liệu giả Commerce" },
    select: { id: true },
  });
  return row.id;
}

const RECORDS: { type: CommerceOpsType; name: string; details: Record<string, unknown> }[] = [
  {
    type: "ECOMMERCE",
    name: "Hồ sơ giả E-commerce · Shopee",
    details: {
      ...emptyDetails("ECOMMERCE"),
      platform: "Shopee",
      shopName: "Shop giả A",
      skuList: "SKU-GIA-01, SKU-GIA-02",
      saleCalendar: [{ name: "Sale giả 12.12", date: "2026-12-12" }],
      targetNmv: 500_000_000,
      targetOrders: 2_000,
      checkNotes: "Kiểm tồn SKU-GIA-01, voucher giảm 10%",
      // Chưa kiểm tồn kho + voucher "Không" → 2 cờ đỏ.
      stockOk: "UNCHECKED",
      voucherApproved: "NO",
    },
  },
  {
    type: "SOCIAL_DTC",
    name: "Hồ sơ giả Social / DTC · Website",
    details: {
      ...emptyDetails("SOCIAL_DTC"),
      websiteUrl: "https://example.com/gia",
      trafficChannels: "Facebook, TikTok",
      contentPlan: "4 bài / tuần (giả)",
      trackingEvents: "Pixel xem trang, thêm giỏ, mua",
      budget: 50_000_000,
      funnelKpi: "CTR 1,5%, CR 2%",
      attributionWindow: "7 ngày click / 1 ngày xem",
    },
  },
  {
    type: "CROSS_BORDER",
    name: "Hồ sơ giả Cross-border · Singapore",
    details: {
      ...emptyDetails("CROSS_BORDER"),
      market: "Singapore",
      platform: "Shopee SG",
      skuList: "SKU-GIA-01",
      // 10 USD × 25.000, landed 150.000, phí 10% → biên Ước tính 30,0% (AC4).
      sellPrice: 10,
      currency: "USD",
      fxRateToVnd: 25_000,
      landedCostVnd: 150_000,
      platformFeePct: 10,
      fulfillment: "Kho giả SG",
      distributionTerms: "Điều kiện giả",
      documents: "Giấy tờ giả",
      evidenceLinks: [{ label: "Bằng chứng giả", url: "https://example.com/gia/sg" }],
    },
  },
];

async function main() {
  console.log(`→ DB: ${describeDb(process.env.DATABASE_URL)}`);
  await seedCommerce(db);
  const templates = await seedProcessTemplates(db);
  console.log(`✅ Mẫu quy trình: ${templates.templates} mẫu mới, ${templates.versions} phiên bản mới.`);
  const admin = await db.user.findFirst({ where: { role: "ADMIN", locked: false }, select: { id: true }, orderBy: { createdAt: "asc" } });
  if (!admin) throw new Error("Chưa có user ADMIN — chạy prisma/seed.ts trước.");

  const created = await db.$transaction(async (tx) => {
    const customerId = await ensureCustomer(tx, admin.id);
    const projectId = await ensureProject(tx, admin.id);
    let count = 0;
    for (const r of RECORDS) {
      if (await tx.commerceOpsRecord.findFirst({ where: { type: r.type, name: r.name }, select: { id: true } })) continue;
      const parsed = parseOpsInput(r.type, { name: r.name, customerId, projectId, picUserId: admin.id, details: r.details });
      if (!parsed.ok) throw new Error(`Dữ liệu giả sai (${r.type}): ${JSON.stringify(parsed.fieldErrors)}`);
      await tx.commerceOpsRecord.create({
        data: { type: r.type, name: r.name, customerId, projectId, picUserId: admin.id, details: parsed.value.details as Prisma.InputJsonValue, createdById: admin.id },
      });
      count++;
    }
    return count;
  });
  console.log(created ? `✅ Commerce: tạo ${created} hồ sơ giả.` : "✅ Đã có hồ sơ giả Commerce — không tạo thêm.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
