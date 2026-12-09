import { config } from "dotenv";
import { PrismaClient, type Prisma } from "@prisma/client";
import { describeDb } from "../prisma/db-guard";
import { fakeFinanceSeedRefusal } from "../src/lib/finance/fake-seed-guard";
import { seedCommerce } from "../src/lib/commerce/commerce-seed";
import { CAMPAIGN_LOG_FIELDS, METRIC_LOG_FIELDS, diffFields } from "../src/lib/commerce/ads-model";
import { vnParts } from "../src/lib/vn-time";

/**
 * Dữ liệu GIẢ cho Commerce Operations (OGS-81 AC7) — tab Media Ads: 4 chiến dịch giả trong tháng hiện tại (giờ VN) cho 2 khách giả,
 * 2 PIC, kèm số liệu theo ngày + log tạo. Tên có chữ "giả", số tiền tròn — nhìn là biết giả.
 *   - "Ads giả · Vượt ngân sách": ngân sách 10.000.000, spend tổng 12.000.000 → cờ đỏ, Chênh −2.000.000 (AC1).
 *   - "Ads giả · Lệch ngưỡng": CPA > ngưỡng, ROAS < ngưỡng → cờ vàng.
 *   - "Ads giả · Bình thường", "Ads giả · Tháng trước" (khung chạy chạm tháng hiện tại từ tháng trước).
 * Tab Livestream (PR2) sẽ thêm ca live giả khi OGS-64 vào develop.
 *
 *   node --import tsx scripts/seed-commerce-ads-live-fake.ts --confirm-fake-db
 *
 * Bắt buộc cờ --confirm-fake-db; từ chối khi NODE_ENV=production hoặc DB là ogs_os (src/lib/finance/fake-seed-guard.ts — dùng chung).
 * Đã có dữ liệu giả ("Ads giả · Vượt ngân sách") → không tạo thêm. DB: DATABASE_URL từ môi trường / .env.local / .env.
 */

config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

const refusal = fakeFinanceSeedRefusal(process.argv.slice(2), process.env);
if (refusal) {
  console.error(`❌ seed-commerce-ads-live-fake: từ chối — ${refusal}.`);
  process.exit(1);
}

const db = new PrismaClient();
type Tx = Prisma.TransactionClient;

const MILLION = 1_000_000;
const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));

async function ensureFakeCustomers(tx: Tx, createdById: string | null) {
  const spaces = await tx.space.findMany({ select: { id: true, type: true }, orderBy: { createdAt: "asc" } });
  const workSpace = spaces.find((s) => s.type === "SCRUM") ?? spaces.find((s) => s.type !== "CRM") ?? spaces[0];
  const crmSpace = spaces.find((s) => s.type === "CRM") ?? workSpace;
  if (!workSpace || !crmSpace) throw new Error("Chưa có space nào — tạo 1 space trước khi chạy dữ liệu giả.");
  const out: { customerId: string; projectId: string }[] = [];
  for (const [customerName, projectName] of [
    ["Khách giả Commerce A", "Dự án giả Commerce A"],
    ["Khách giả Commerce B", "Dự án giả Commerce B"],
  ]) {
    const project =
      (await tx.spaceProject.findFirst({ where: { spaceId: workSpace.id, name: projectName }, select: { id: true } })) ??
      (await tx.spaceProject.create({ data: { spaceId: workSpace.id, name: projectName, createdById, goalNote: "Dữ liệu giả Commerce" }, select: { id: true } }));
    const customer =
      (await tx.crmCustomer.findFirst({ where: { spaceId: crmSpace.id, name: customerName }, select: { id: true } })) ??
      (await tx.crmCustomer.create({
        data: { spaceId: crmSpace.id, name: customerName, normalizedName: customerName.toLowerCase(), notes: "Dữ liệu giả Commerce" },
        select: { id: true },
      }));
    await tx.crmCustomerProject.upsert({
      where: { customerId_projectId: { customerId: customer.id, projectId: project.id } },
      create: { customerId: customer.id, projectId: project.id, createdById },
      update: {},
    });
    out.push({ customerId: customer.id, projectId: project.id });
  }
  return out;
}

interface FakeCampaign {
  name: string;
  link: number;
  pic: number;
  budget: number;
  start: Date;
  end: Date;
  cpa: number | null;
  roas: number | null;
  /** [ngày trong tháng, spend, doanh thu, đơn, đơn sau hoàn]. */
  days: [number, number, number, number, number | null][];
}

async function main() {
  console.log(`→ DB: ${describeDb(process.env.DATABASE_URL)}`);
  await seedCommerce(db);
  if (await db.commerceAdsCampaign.findFirst({ where: { name: "Ads giả · Vượt ngân sách" }, select: { id: true } })) {
    console.log("✅ Đã có dữ liệu giả Commerce (Ads giả · Vượt ngân sách) — không tạo thêm.");
    return;
  }
  const people = await db.user.findMany({ where: { locked: false, role: { not: "SYSTEM" } }, select: { id: true }, orderBy: { createdAt: "asc" }, take: 3 });
  if (people.length === 0) throw new Error("Chưa có người dùng nào — tạo người dùng trước.");
  const pic = (i: number) => people[i % people.length].id;
  const by = people[0].id;
  const { year: y, month: m } = vnParts();
  const prev = m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 };

  const campaigns: FakeCampaign[] = [
    {
      name: "Ads giả · Vượt ngân sách",
      link: 0,
      pic: 0,
      budget: 10 * MILLION,
      start: day(y, m, 1),
      end: day(y, m, 20),
      cpa: null,
      roas: null,
      days: [
        [1, 3 * MILLION, 9 * MILLION, 30, 28],
        [2, 4 * MILLION, 10 * MILLION, 35, 33],
        [3, 5 * MILLION, 11 * MILLION, 40, null],
      ],
    },
    {
      name: "Ads giả · Lệch ngưỡng",
      link: 1,
      pic: 1,
      budget: 20 * MILLION,
      start: day(y, m, 5),
      end: day(y, m, 25),
      cpa: 100_000,
      roas: 3,
      days: [
        [5, 2 * MILLION, 4 * MILLION, 10, 9],
        [6, 2 * MILLION, 4 * MILLION, 10, 8],
      ],
    },
    {
      name: "Ads giả · Bình thường",
      link: 0,
      pic: 1,
      budget: 15 * MILLION,
      start: day(y, m, 1),
      end: day(y, m, 28),
      cpa: 200_000,
      roas: 2,
      days: [
        [1, 1 * MILLION, 5 * MILLION, 20, 19],
        [2, 1 * MILLION, 6 * MILLION, 22, 20],
      ],
    },
    {
      name: "Ads giả · Tháng trước",
      link: 1,
      pic: 2,
      budget: 8 * MILLION,
      start: day(prev.y, prev.m, 20),
      end: day(y, m, 3),
      cpa: null,
      roas: null,
      days: [[2, 1 * MILLION, 2 * MILLION, 5, null]],
    },
  ];

  await db.$transaction(
    async (tx) => {
      const links = await ensureFakeCustomers(tx, by);
      for (const c of campaigns) {
        const data = {
          customerId: links[c.link].customerId,
          projectId: links[c.link].projectId,
          picUserId: pic(c.pic),
          name: c.name,
          objective: "Mục tiêu giả — tăng đơn",
          approvedBudgetVnd: c.budget,
          startDate: c.start,
          endDate: c.end,
          brief: "Brief giả",
          skuText: "SKU giả 01, SKU giả 02",
          cpaThresholdVnd: c.cpa,
          roasThreshold: c.roas,
          changeApproverId: null,
          archived: false,
        };
        const created = await tx.commerceAdsCampaign.create({ data: { ...data, createdById: by }, select: { id: true } });
        const record = { ...data, startDate: data.startDate.toISOString().slice(0, 10), endDate: data.endDate.toISOString().slice(0, 10) };
        await tx.commerceChangeLog.createMany({
          data: diffFields(null, record, CAMPAIGN_LOG_FIELDS).map((ch) => ({ entityType: "ADS_CAMPAIGN", entityId: created.id, userId: by, action: "CREATE", ...ch })),
        });
        for (const [d, spend, revenue, orders, net] of c.days) {
          const date = day(y, m, d);
          const values = { spendVnd: spend, attributedRevenueVnd: revenue, ordersSuccess: orders, ordersNetAfterReturn: net };
          const metric = await tx.commerceAdsMetric.create({ data: { campaignId: created.id, date, ...values, source: "MANUAL", updatedById: by }, select: { id: true } });
          await tx.commerceChangeLog.createMany({
            data: diffFields(null, values, METRIC_LOG_FIELDS).map((ch) => ({ entityType: "ADS_METRIC", entityId: metric.id, userId: by, action: "CREATE", ...ch })),
          });
        }
      }
    },
    { timeout: 60_000 },
  );
  console.log(`✅ Đã tạo ${campaigns.length} chiến dịch Ads giả (tháng ${m}/${y}). Mở /commerce?tab=ads.`);
}

main()
  .catch((err) => {
    console.error("❌ seed-commerce-ads-live-fake lỗi:", err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
