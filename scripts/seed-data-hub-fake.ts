import { config } from "dotenv";
import { Prisma, PrismaClient } from "@prisma/client";
import { describeDb } from "../prisma/db-guard";
import { fakeFinanceSeedRefusal } from "../src/lib/finance/fake-seed-guard";
import { seedDataHub } from "../src/lib/data-hub/data-hub-seed";
import { planSnapshot } from "../src/lib/data-hub/kpi-model";

/**
 * Dữ liệu GIẢ cho Từ điển KPI (OGS-83): KPI mẫu GMV / NMV / Cohort hoàn-hủy, mỗi KPI có v1 và v2 (công thức MẪU), số chốt giả theo
 * tháng (tháng 9–11/2026 ghi v1; GMV chốt thêm tháng 12/2026 ghi v2), nơi dùng khai sẵn. Tên / ghi chú có chữ "giả", số tròn — nhìn là
 * biết giả. KHÔNG dùng công thức / số thật của OGS (OGS tự nhập sau). NMV để trống tháng 12 để người thử tự chốt và thấy ghi v2 (AC4).
 *
 *   node --import tsx scripts/seed-data-hub-fake.ts --confirm-fake-db
 *
 * Bắt buộc cờ --confirm-fake-db; từ chối khi NODE_ENV=production hoặc DB là ogs_os (dùng chung chốt chặn của Finance —
 * src/lib/finance/fake-seed-guard.ts). KPI cùng mã đã có → bỏ qua KPI đó (chạy lại không trùng).
 */

config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

const refusal = fakeFinanceSeedRefusal(process.argv.slice(2), process.env);
if (refusal) {
  console.error(`❌ seed-data-hub-fake: từ chối — ${refusal}.`);
  process.exit(1);
}

const db = new PrismaClient();
const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`);

interface FakeKpi {
  code: string;
  name: string;
  definition: string;
  source: string;
  grain: "SHOP" | "SKU" | "ORDER";
  versions: { definition: string; formula: string; effectiveFrom: string }[];
  snapshots: { period: string; value: number }[];
  usages: { name: string; path: string }[];
}

const KPIS: FakeKpi[] = [
  {
    code: "GMV",
    name: "GMV (giả)",
    definition: "Tổng giá trị đơn đặt trong kỳ (dữ liệu giả).",
    source: "Sàn TMĐT — file xuất đơn (giả)",
    grain: "ORDER",
    versions: [
      { definition: "Tổng giá trị đơn đã đặt, gồm cả đơn hủy (mẫu).", formula: "SUM(giá trị đơn) — công thức mẫu", effectiveFrom: "2026-01-01" },
      { definition: "Tổng giá trị đơn đã đặt, trừ đơn hủy trước khi giao (mẫu).", formula: "SUM(giá trị đơn) − SUM(đơn hủy trước giao) — công thức mẫu", effectiveFrom: "2026-12-01" },
    ],
    snapshots: [
      { period: "2026-09", value: 1_500_000_000 },
      { period: "2026-10", value: 1_620_000_000 },
      { period: "2026-11", value: 1_800_000_000 },
      { period: "2026-12", value: 600_000_000 },
    ],
    usages: [
      { name: "Commerce Operations (giả)", path: "/commerce" },
      { name: "Tổng quan CEO (giả)", path: "/ceo" },
    ],
  },
  {
    code: "NMV",
    name: "NMV (giả)",
    definition: "Giá trị đơn thực nhận sau hoàn / hủy (dữ liệu giả).",
    source: "Sàn TMĐT — đối soát (giả)",
    grain: "ORDER",
    versions: [
      { definition: "GMV trừ đơn hủy (mẫu).", formula: "GMV − hủy — công thức mẫu", effectiveFrom: "2026-01-01" },
      { definition: "GMV trừ đơn hủy và đơn hoàn trong 30 ngày (mẫu).", formula: "GMV − hủy − hoàn(30 ngày) — công thức mẫu", effectiveFrom: "2026-12-01" },
    ],
    snapshots: [
      { period: "2026-09", value: 1_200_000_000 },
      { period: "2026-10", value: 1_300_000_000 },
      { period: "2026-11", value: 1_450_000_000 },
    ],
    usages: [
      { name: "Tổng quan CEO (giả)", path: "/ceo" },
      { name: "Goals — mục tiêu NMV (giả)", path: "/goals" },
    ],
  },
  {
    code: "COHORT_RETURN",
    name: "Cohort hoàn / hủy (giả)",
    definition: "Tỉ lệ đơn hoàn / hủy theo tháng đặt (cohort) — dữ liệu giả.",
    source: "Sàn TMĐT — file hoàn hủy (giả)",
    grain: "SHOP",
    versions: [
      { definition: "Đơn hoàn hoặc hủy ÷ đơn đặt, gán về tháng đặt (mẫu).", formula: "(hoàn + hủy) ÷ đơn đặt — công thức mẫu", effectiveFrom: "2026-01-01" },
      { definition: "Như v1 nhưng chỉ tính hoàn trong 30 ngày sau giao (mẫu).", formula: "(hoàn 30 ngày + hủy) ÷ đơn đặt — công thức mẫu", effectiveFrom: "2026-12-01" },
    ],
    snapshots: [
      { period: "2026-10", value: 0.12 },
      { period: "2026-11", value: 0.1 },
    ],
    usages: [{ name: "Commerce Operations (giả)", path: "/commerce" }],
  },
];

async function main() {
  console.log(`seed-data-hub-fake → ${describeDb(process.env.DATABASE_URL)}`);
  await seedDataHub(db);
  const admin = await db.user.findFirst({ where: { role: "ADMIN", locked: false }, select: { id: true }, orderBy: { createdAt: "asc" } });
  const by = admin?.id ?? null;
  let created = 0;
  for (const k of KPIS) {
    if (await db.kpiDefinition.findUnique({ where: { code: k.code }, select: { id: true } })) {
      console.log(`• ${k.code} đã có — bỏ qua`);
      continue;
    }
    await db.$transaction(async (tx) => {
      const kpi = await tx.kpiDefinition.create({
        data: { code: k.code, name: k.name, definition: k.definition, source: k.source, grain: k.grain, createdById: by },
        select: { id: true },
      });
      // v1 + số chốt các kỳ trước khi có v2, rồi mới tạo v2 — đúng thứ tự thật (số cũ ghi v1, kỳ sau ghi v2).
      const versions: { id: string; versionNo: number; effectiveFrom: Date }[] = [];
      const locked: string[] = [];
      const lockUpTo = async (lastPeriodBefore: Date | null) => {
        for (const s of k.snapshots) {
          if (locked.includes(s.period)) continue;
          if (lastPeriodBefore && `${s.period}-01` >= lastPeriodBefore.toISOString().slice(0, 10)) continue;
          const plan = planSnapshot(s.period, versions, locked);
          if (!plan.ok) throw new Error(`${k.code} ${s.period}: ${plan.error}`);
          await tx.kpiSnapshot.create({
            data: { kpiId: kpi.id, period: s.period, value: new Prisma.Decimal(s.value), versionId: plan.versionId, note: "Số giả", lockedById: by },
          });
          locked.push(s.period);
        }
      };
      for (const [i, v] of k.versions.entries()) {
        const next = k.versions[i + 1];
        const row = await tx.kpiVersion.create({
          data: { kpiId: kpi.id, versionNo: i + 1, definition: v.definition, formula: v.formula, effectiveFrom: day(v.effectiveFrom), createdById: by },
          select: { id: true, versionNo: true, effectiveFrom: true },
        });
        versions.push(row);
        await lockUpTo(next ? day(next.effectiveFrom) : null);
      }
      await tx.kpiUsage.createMany({ data: k.usages.map((u) => ({ kpiId: kpi.id, name: u.name, path: u.path, createdById: by })), skipDuplicates: true });
    });
    created++;
    console.log(`✅ ${k.code}: ${k.versions.length} phiên bản, ${k.snapshots.length} kỳ chốt, ${k.usages.length} nơi dùng`);
  }
  console.log(`Xong — ${created} KPI giả mới.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
