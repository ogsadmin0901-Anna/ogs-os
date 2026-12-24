import { config } from "dotenv";
import { PrismaClient, type Prisma } from "@prisma/client";
import { describeDb } from "../prisma/db-guard";
import { fakeFinanceSeedRefusal } from "../src/lib/finance/fake-seed-guard";
import { nextFinanceCode } from "../src/lib/finance/finance-codes";
import { seedFinance } from "../src/lib/finance/finance-seed";

/**
 * Dữ liệu GIẢ cho Finance (OGS-69 AC8) — tạo đủ 6 loại bản ghi (Cost Center, Nhà cung cấp, Hợp đồng / Phụ lục, Hóa đơn + chặng thu,
 * Khoản chi, Giao dịch NH) trải qua 2 năm 2026–2027, kèm khách / dự án giả để xem tab "Hợp đồng & Thanh toán" của hồ sơ khách.
 * Tên có chữ "giả", số tiền tròn — nhìn là biết giả. KHÔNG dùng số / công thức thật của OGS.
 *
 *   node --import tsx scripts/seed-finance-fake.ts --confirm-fake-db
 *
 * Bắt buộc cờ --confirm-fake-db; từ chối khi NODE_ENV=production hoặc DB là ogs_os (src/lib/finance/fake-seed-guard.ts).
 * Mã INV / EXP / BNK lấy năm theo "ngày tạo" giả = ngày chứng từ → có cả INV-2026-… và INV-2027-… (kiểm AC1: số không reset).
 * Đã có dữ liệu giả (NCC "NCC giả 01") → không tạo thêm. DB: DATABASE_URL từ môi trường / .env.local / .env.
 *
 * Phần 2 (OGS-85, báo cáo DT/CP/LN): bộ 3 tháng T9–T11/2026 — thêm hóa đơn / khoản chi mỗi tháng, Kế hoạch (fin_plan_line,
 * source FAKE_SEED) cho 3 tháng nhưng THIẾU dòng CC03 của T10, 1 hợp đồng không có dự án (có hóa đơn T10), 1 khoản chi không gắn hợp
 * đồng + thiếu CC (T10, dòng "Chi phí chưa phân loại"), 1 khoản chi gắn hợp đồng + thiếu CC (T10, vẫn vào Giá vốn). Chi phí lương chỉ
 * là 1 khoản tổng theo CC04, không có tên NV. Đã có Kế hoạch FAKE_SEED → bỏ qua phần 2. Chạy lại an toàn.
 */

config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

const refusal = fakeFinanceSeedRefusal(process.argv.slice(2), process.env);
if (refusal) {
  console.error(`❌ seed-finance-fake: từ chối — ${refusal}.`);
  process.exit(1);
}

const db = new PrismaClient();
type Tx = Prisma.TransactionClient;

const MILLION = 1_000_000;
/** "YYYY-MM-DD" → Date UTC-midnight (cột @db.Date). */
const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
/** Thời điểm tạo giả = 09:00 giờ VN của ngày chứng từ. */
const at = (ymd: string) => new Date(`${ymd}T02:00:00Z`);

async function ensureFakeProjects(tx: Tx, createdById: string | null) {
  const spaces = await tx.space.findMany({ select: { id: true, type: true }, orderBy: { createdAt: "asc" } });
  const workSpace = spaces.find((s) => s.type === "SCRUM") ?? spaces.find((s) => s.type !== "CRM") ?? spaces[0];
  if (!workSpace) throw new Error("Chưa có space nào — tạo 1 space trước khi chạy dữ liệu giả.");
  const crmSpace = spaces.find((s) => s.type === "CRM") ?? null;

  const projects = [];
  for (const name of ["Dự án giả A", "Dự án giả B", "Dự án giả C"]) {
    const found = await tx.spaceProject.findFirst({ where: { spaceId: workSpace.id, name }, select: { id: true } });
    projects.push(found ?? (await tx.spaceProject.create({ data: { spaceId: workSpace.id, name, createdById, goalNote: "Dữ liệu giả Finance" }, select: { id: true } })));
  }
  let customers = 0;
  if (crmSpace) {
    const links: [string, number[]][] = [
      ["Khách giả A", [0, 1]],
      ["Khách giả B", [2]],
    ];
    for (const [name, idx] of links) {
      const found = await tx.crmCustomer.findFirst({ where: { spaceId: crmSpace.id, name }, select: { id: true } });
      const customer =
        found ?? (await tx.crmCustomer.create({ data: { spaceId: crmSpace.id, name, normalizedName: name.toLowerCase(), notes: "Dữ liệu giả Finance" }, select: { id: true } }));
      customers++;
      for (const i of idx) {
        await tx.crmCustomerProject.upsert({
          where: { customerId_projectId: { customerId: customer.id, projectId: projects[i].id } },
          create: { customerId: customer.id, projectId: projects[i].id, createdById },
          update: {},
        });
      }
    }
  }
  return { projects: projects.map((p) => p.id), customers };
}

async function main() {
  console.log(`→ DB: ${describeDb(process.env.DATABASE_URL)}`);
  await seedFinance(db);
  if (await db.finVendor.findFirst({ where: { name: "NCC giả 01" }, select: { id: true } })) {
    console.log("✅ Đã có dữ liệu giả Finance (NCC giả 01) — không tạo thêm phần 1.");
  } else {
    await seedBase();
  }
  await seedPnlThreeMonths();
}

async function seedBase() {
  const admin = await db.user.findFirst({ where: { role: "ADMIN", locked: false }, select: { id: true }, orderBy: { createdAt: "asc" } });
  const by = admin?.id ?? null;
  const cc = new Map((await db.finCostCenter.findMany({ select: { id: true, code: true } })).map((c) => [c.code, c.id]));
  const ccId = (code: string) => cc.get(code)!;

  const counts = await db.$transaction(
    async (tx) => {
      const { projects, customers } = await ensureFakeProjects(tx, by);

      // ---------- Nhà cung cấp ----------
      const vendor = async (name: string, when: string, extra: { taxCode?: string; contactName?: string } = {}) =>
        tx.finVendor.create({
          data: { code: await nextFinanceCode(tx, "VEN", at(when)), name, note: "Dữ liệu giả", createdById: by, createdAt: at(when), ...extra },
          select: { id: true },
        });
      const v1 = await vendor("NCC giả 01", "2026-01-05", { taxCode: "0000000001", contactName: "Người liên hệ giả 1" });
      const v2 = await vendor("NCC giả 02", "2026-01-05", { taxCode: "0000000002" });
      const partner = await vendor("Đối tác giả thu hộ", "2026-02-01", { contactName: "Người liên hệ giả 2" });
      const v3 = await vendor("NCC giả 03", "2026-03-01");

      // ---------- Hợp đồng / Phụ lục ----------
      const contract = async (when: string, data: Omit<Prisma.FinContractUncheckedCreateInput, "code" | "createdAt" | "createdById">) =>
        tx.finContract.create({ data: { ...data, code: await nextFinanceCode(tx, "CON", at(when)), createdById: by, createdAt: at(when) }, select: { id: true } });
      const conA = await contract("2026-01-10", {
        projectId: projects[0],
        title: "Hợp đồng giả A — dịch vụ năm 2026",
        status: "Đang thực hiện",
        billingFrequency: "Hàng quý",
        revenueRecognition: "Theo tháng",
        signedDate: day("2026-01-10"),
        startDate: day("2026-01-01"),
        endDate: day("2026-12-31"),
        valueExVat: 400 * MILLION,
        vatRate: 10,
        costCenterId: ccId("CC01"),
        ownerId: by,
        docUrl: "https://example.com/gia/con-a.pdf",
      });
      const conB = await contract("2026-06-01", {
        projectId: projects[1],
        title: "Hợp đồng giả B — thu qua đối tác",
        status: "Đang thực hiện",
        billingFrequency: "Theo mốc",
        startDate: day("2026-06-01"),
        endDate: day("2027-05-31"),
        valueExVat: 200 * MILLION,
        vatRate: 10,
        costCenterId: ccId("CC01"),
        collectionRoute: "PARTNER",
        partnerVendorId: partner.id,
        docUrl: "https://example.com/gia/con-b.pdf",
      });
      const annexA = await contract("2026-07-01", {
        kind: "ANNEX",
        parentContractId: conA.id,
        projectId: projects[0],
        title: "Phụ lục giả A1 — mở rộng phạm vi",
        status: "Đã ký",
        billingFrequency: "Một lần",
        signedDate: day("2026-07-01"),
        startDate: day("2026-07-01"),
        endDate: day("2026-09-30"),
        valueExVat: 100 * MILLION,
        vatRate: 10,
        costCenterId: ccId("CC01"),
      });
      const conC = await contract("2027-01-05", {
        projectId: projects[2],
        title: "Hợp đồng giả C — năm 2027",
        status: "Đang review HD",
        billingFrequency: "Hàng tháng",
        startDate: day("2027-01-01"),
        endDate: day("2027-12-31"),
        valueExVat: 120 * MILLION,
        vatRate: 8,
        costCenterId: ccId("CC03"),
      });
      await contract("2027-02-01", {
        projectId: projects[2],
        title: "Hợp đồng giả D — chưa có hóa đơn",
        status: "Chờ ký",
        billingFrequency: "Chưa nhập",
        valueExVat: 0,
        vatRate: 10,
        costCenterId: ccId("CC02"),
      });

      // ---------- Giao dịch NH ----------
      const bank = async (when: string, direction: "IN" | "OUT", amount: number, counterparty: string) =>
        tx.finBankTransaction.create({
          data: {
            code: await nextFinanceCode(tx, "BNK", at(when)),
            date: day(when),
            direction,
            amount,
            account: "TK giả 0001",
            counterparty,
            content: "Giao dịch giả",
            reference: `REF-GIA-${when}`,
            createdById: by,
            createdAt: at(when),
          },
          select: { id: true },
        });
      // Tạo theo đúng thứ tự thời gian → số trong mã tăng dần, sang 2027 không reset (BNK-2027-0005…).
      const bOut1 = await bank("2026-03-15", "OUT", 55 * MILLION, "NCC giả 01");
      const bIn1 = await bank("2026-04-05", "IN", 110 * MILLION, "Khách giả A");
      const bIn2 = await bank("2026-07-10", "IN", 220 * MILLION, "Khách giả A");
      const bIn3 = await bank("2026-10-20", "IN", 110 * MILLION, "Đối tác giả thu hộ");
      const bIn4 = await bank("2027-01-15", "IN", 110 * MILLION, "Khách giả A");
      const bOut2 = await bank("2027-02-10", "OUT", 22 * MILLION, "NCC giả 02");

      // ---------- Hóa đơn + chặng thu ----------
      const invoice = async (when: string, contractId: string, amount: number, due: string, vatRate = 10, docUrl: string | null = "https://example.com/gia/inv.pdf") =>
        tx.finInvoice.create({
          data: {
            code: await nextFinanceCode(tx, "INV", at(when)),
            contractId,
            invoiceNo: `GIA-${when}`,
            issueDate: day(when),
            dueDate: day(due),
            amountExVat: amount,
            vatRate,
            docUrl,
            note: "Hóa đơn giả",
            createdById: by,
            createdAt: at(when),
          },
          select: { id: true },
        });
      const leg = (invoiceId: string, route: string, amount: number, when: string, bankTransactionId: string | null, docUrl: string | null = "https://example.com/gia/uy-nhiem-chi.pdf") =>
        tx.finInvoiceLeg.create({ data: { invoiceId, route, amount, date: day(when), bankTransactionId, docUrl, createdById: by, createdAt: at(when) } });

      // Hóa đơn tạo theo thứ tự thời gian (INV-2026-001…005 rồi INV-2027-006…), chặng thu sau.
      // A: Q1 đã thu đủ; Q2 + phụ lục thu chung 1 BNK; Q4 2026 chưa thu (quá hạn, chưa có chứng từ); 2027 thu một phần.
      // B (qua đối tác): mốc 1 đã về OGS qua đối tác; mốc 2 khách đã trả đối tác nhưng đối tác chưa chuyển về (chưa xác minh).
      // C: 2027 chưa thu, chưa đến hạn.
      const iA1 = await invoice("2026-03-31", conA.id, 100 * MILLION, "2026-04-15");
      const iA2 = await invoice("2026-06-30", conA.id, 100 * MILLION, "2026-07-15");
      const iAnnex = await invoice("2026-07-05", annexA.id, 100 * MILLION, "2026-07-20");
      const iB1 = await invoice("2026-09-30", conB.id, 100 * MILLION, "2026-10-31");
      await invoice("2026-12-31", conA.id, 100 * MILLION, "2027-01-15", 10, null);
      const iA4 = await invoice("2027-01-10", conA.id, 100 * MILLION, "2027-02-10");
      const iB2 = await invoice("2027-02-28", conB.id, 100 * MILLION, "2027-03-31");
      await invoice("2027-03-01", conC.id, 10 * MILLION, "2027-12-31", 8);

      await leg(iA1.id, "CLIENT_OGS", 110 * MILLION, "2026-04-05", bIn1.id);
      await leg(iA2.id, "CLIENT_OGS", 110 * MILLION, "2026-07-10", bIn2.id);
      await leg(iAnnex.id, "CLIENT_OGS", 110 * MILLION, "2026-07-10", bIn2.id);
      await leg(iB1.id, "CLIENT_PARTNER", 110 * MILLION, "2026-10-10", null);
      await leg(iB1.id, "PARTNER_OGS", 110 * MILLION, "2026-10-20", bIn3.id);
      await leg(iA4.id, "CLIENT_OGS", 55 * MILLION, "2027-01-15", bIn4.id);
      await leg(iB2.id, "CLIENT_PARTNER", 110 * MILLION, "2027-03-05", null, null);

      // ---------- Khoản chi ----------
      const expense = async (when: string, data: Omit<Prisma.FinExpenseUncheckedCreateInput, "code" | "date" | "createdAt" | "createdById">) =>
        tx.finExpense.create({ data: { ...data, code: await nextFinanceCode(tx, "EXP", at(when)), date: day(when), createdById: by, createdAt: at(when) } });
      await expense("2026-03-15", { vendorId: v1.id, costCenterId: ccId("CC01"), contractId: conA.id, description: "Chi phí giả triển khai A", amountExVat: 50 * MILLION, vatRate: 10, bankTransactionId: bOut1.id });
      await expense("2026-08-20", { vendorId: v2.id, costCenterId: ccId("CC01"), contractId: annexA.id, description: "Chi phí giả phụ lục A1", amountExVat: 30 * MILLION, vatRate: 10 });
      await expense("2026-11-11", { vendorId: v3.id, costCenterId: ccId("CC02"), description: "Chi phí giả vận hành", amountExVat: 10 * MILLION, vatRate: 10 });
      await expense("2027-02-10", { vendorId: v2.id, costCenterId: ccId("CC01"), contractId: conB.id, description: "Chi phí giả triển khai B", amountExVat: 20 * MILLION, vatRate: 10, bankTransactionId: bOut2.id });
      await expense("2027-03-03", { vendorId: v1.id, costCenterId: ccId("CC04"), description: "Chi phí giả hành chính", amountExVat: 5 * MILLION, vatRate: 0 });

      // ---------- OGS-250: dòng khớp "OS (cũ)" cho mọi liên kết chặng thu / khoản chi → giao dịch NH (như file SQL chuyển dữ liệu) ----------
      const linkedLegs = await tx.finInvoiceLeg.findMany({
        where: { bankTransactionId: { not: null } },
        select: { id: true, amount: true, bankTransactionId: true, invoice: { select: { id: true, code: true } } },
        orderBy: [{ date: "asc" }, { createdAt: "asc" }],
      });
      for (const l of linkedLegs) {
        await tx.finBankMatch.create({
          data: {
            code: await nextFinanceCode(tx, "MAT"),
            bankTransactionId: l.bankTransactionId!,
            docType: "INV",
            docCode: l.invoice.code,
            invoiceId: l.invoice.id,
            amount: l.amount,
            source: "OS (cũ)",
            legacyRef: `leg:${l.id}`,
            createdById: by,
          },
        });
      }
      const linkedExpenses = await tx.finExpense.findMany({
        where: { bankTransactionId: { not: null } },
        select: { id: true, code: true, amountExVat: true, vatRate: true, bankTransactionId: true },
        orderBy: [{ date: "asc" }, { createdAt: "asc" }],
      });
      for (const e of linkedExpenses) {
        await tx.finBankMatch.create({
          data: {
            code: await nextFinanceCode(tx, "MAT"),
            bankTransactionId: e.bankTransactionId!,
            docType: "EXP",
            docCode: e.code,
            expenseId: e.id,
            amount: Math.round((Number(e.amountExVat) * (100 + Number(e.vatRate))) / 100),
            source: "OS (cũ)",
            legacyRef: `exp:${e.id}`,
            createdById: by,
          },
        });
      }

      return { customers, projects: projects.length };
    },
    { timeout: 60_000 },
  );

  const [vendors, contracts, invoices, legs, expenses, banks, costCenters] = await Promise.all([
    db.finVendor.count(),
    db.finContract.count(),
    db.finInvoice.count(),
    db.finInvoiceLeg.count(),
    db.finExpense.count(),
    db.finBankTransaction.count(),
    db.finCostCenter.count(),
  ]);
  console.log(
    `✅ Dữ liệu giả Finance: ${costCenters} Cost Center, ${vendors} NCC, ${contracts} hợp đồng / phụ lục, ${invoices} hóa đơn (${legs} chặng thu), ` +
      `${expenses} khoản chi, ${banks} giao dịch NH · ${counts.projects} dự án giả, ${counts.customers} khách giả.`,
  );
}

// ---------- Phần 2 — OGS-85: bộ 3 tháng T9–T11/2026 cho báo cáo Doanh thu / Chi phí / Lợi nhuận ----------

/** Kế hoạch giả theo tháng (trước VAT). T10 cố ý THIẾU CC:CC03 (kiểm "Chưa có"); CC01 = 0 (kiểm "% đạt" = "—"). */
const FAKE_PLAN: Record<string, Record<string, number>> = {
  "2026-09": { REVENUE: 200, COGS: 40, "CC:CC01": 0, "CC:CC02": 15, "CC:CC03": 10, "CC:CC04": 20 },
  "2026-10": { REVENUE: 150, COGS: 40, "CC:CC01": 0, "CC:CC02": 15, "CC:CC04": 20 },
  "2026-11": { REVENUE: 150, COGS: 30, "CC:CC01": 0, "CC:CC02": 15, "CC:CC03": 10, "CC:CC04": 20 },
};

async function seedPnlThreeMonths() {
  if (await db.finPlanLine.findFirst({ where: { source: "FAKE_SEED" }, select: { id: true } })) {
    console.log("✅ Đã có Kế hoạch giả (FAKE_SEED) — không tạo thêm phần 2 (OGS-85).");
    return;
  }
  const admin = await db.user.findFirst({ where: { role: "ADMIN", locked: false }, select: { id: true }, orderBy: { createdAt: "asc" } });
  const by = admin?.id ?? null;
  const cc = new Map((await db.finCostCenter.findMany({ select: { id: true, code: true } })).map((c) => [c.code, c.id]));
  const ccId = (code: string) => cc.get(code)!;
  const conA = await db.finContract.findFirst({ where: { title: "Hợp đồng giả A — dịch vụ năm 2026" }, select: { id: true, projectId: true } });
  const conB = await db.finContract.findFirst({ where: { title: "Hợp đồng giả B — thu qua đối tác" }, select: { id: true, projectId: true } });
  const v1 = await db.finVendor.findFirst({ where: { name: "NCC giả 01" }, select: { id: true } });
  const v3 = await db.finVendor.findFirst({ where: { name: "NCC giả 03" }, select: { id: true } });
  if (!conA || !conB || !v1 || !v3) throw new Error("Thiếu dữ liệu giả phần 1 (hợp đồng giả A / B, NCC giả 01 / 03) — xoá dữ liệu giả rồi chạy lại.");
  const service = await db.crmServiceCategory.findFirst({ where: { active: true }, select: { id: true }, orderBy: { order: "asc" } });

  const result = await db.$transaction(
    async (tx) => {
      // Kênh / dịch vụ cho dự án giả (chỉ khi còn trống) → thử được bộ lọc Kênh / Service Category.
      if (conA.projectId) {
        await tx.spaceProject.updateMany({ where: { id: conA.projectId, channel: null }, data: { channel: "DIRECT" } });
        if (service) await tx.spaceProject.updateMany({ where: { id: conA.projectId, serviceCategoryId: null }, data: { serviceCategoryId: service.id } });
      }
      if (conB.projectId) await tx.spaceProject.updateMany({ where: { id: conB.projectId, channel: null }, data: { channel: "PMAX" } });

      const conE = await tx.finContract.create({
        data: {
          code: await nextFinanceCode(tx, "CON", at("2026-10-01")),
          projectId: null,
          title: "Hợp đồng giả E — chưa gắn dự án",
          status: "Đang thực hiện",
          billingFrequency: "Một lần",
          startDate: day("2026-10-01"),
          endDate: day("2026-12-31"),
          valueExVat: 40 * MILLION,
          vatRate: 10,
          costCenterId: ccId("CC01"),
          createdById: by,
          createdAt: at("2026-10-01"),
        },
        select: { id: true },
      });

      const invoice = async (when: string, contractId: string, amount: number) =>
        tx.finInvoice.create({
          data: {
            code: await nextFinanceCode(tx, "INV", at(when)),
            contractId,
            invoiceNo: `GIA-PNL-${when}`,
            issueDate: day(when),
            dueDate: day(when),
            amountExVat: amount * MILLION,
            vatRate: 10,
            note: "Hóa đơn giả (báo cáo DT/CP/LN)",
            createdById: by,
            createdAt: at(when),
          },
          select: { id: true },
        });
      await invoice("2026-09-15", conA.id, 80);
      await invoice("2026-10-10", conA.id, 90);
      await invoice("2026-10-25", conE.id, 40);
      await invoice("2026-11-05", conB.id, 60);
      await invoice("2026-11-20", conA.id, 70);

      const expense = async (when: string, amount: number, data: { costCenter: string | null; contractId?: string; vendorId?: string; description: string }) =>
        tx.finExpense.create({
          data: {
            code: await nextFinanceCode(tx, "EXP", at(when)),
            date: day(when),
            vendorId: data.vendorId ?? null,
            costCenterId: data.costCenter ? ccId(data.costCenter) : null,
            contractId: data.contractId ?? null,
            description: data.description,
            amountExVat: amount * MILLION,
            vatRate: 10,
            createdById: by,
            createdAt: at(when),
          },
        });
      // T9
      await expense("2026-09-10", 30, { costCenter: "CC01", contractId: conA.id, vendorId: v1.id, description: "Chi phí giả triển khai A (T9)" });
      await expense("2026-09-12", 15, { costCenter: "CC02", vendorId: v3.id, description: "Chi phí giả vận hành (T9)" });
      await expense("2026-09-20", 20, { costCenter: "CC04", description: "Chi phí giả hành chính & nhân sự — tổng tháng (T9)" });
      await expense("2026-09-25", 8, { costCenter: "CC03", description: "Chi phí giả marketing (T9)" });
      // T10 — có 2 khoản thiếu CC
      await expense("2026-10-08", 25, { costCenter: "CC01", contractId: conB.id, vendorId: v1.id, description: "Chi phí giả triển khai B (T10)" });
      await expense("2026-10-15", 12, { costCenter: "CC02", vendorId: v3.id, description: "Chi phí giả vận hành (T10)" });
      await expense("2026-10-18", 20, { costCenter: "CC04", description: "Chi phí giả hành chính & nhân sự — tổng tháng (T10)" });
      await expense("2026-10-22", 5, { costCenter: null, description: "Chi phí giả chưa phân loại (T10)" });
      await expense("2026-10-28", 10, { costCenter: null, contractId: conA.id, description: "Chi phí giả gắn HĐ A, thiếu CC (T10)" });
      // T11 (đã có sẵn khoản CC02 10 triệu ngày 11/11 từ phần 1)
      await expense("2026-11-08", 20, { costCenter: "CC01", contractId: conA.id, vendorId: v1.id, description: "Chi phí giả triển khai A (T11)" });
      await expense("2026-11-15", 9, { costCenter: "CC03", description: "Chi phí giả marketing (T11)" });
      await expense("2026-11-18", 20, { costCenter: "CC04", description: "Chi phí giả hành chính & nhân sự — tổng tháng (T11)" });

      const lines = Object.entries(FAKE_PLAN).flatMap(([month, byKey]) =>
        Object.entries(byKey).map(([lineKey, amount]) => ({ month, lineKey, amount: amount * MILLION, source: "FAKE_SEED" })),
      );
      await tx.finPlanLine.createMany({ data: lines, skipDuplicates: true });
      return { invoices: 5, expenses: 12, planLines: lines.length };
    },
    { timeout: 60_000 },
  );
  console.log(
    `✅ Dữ liệu giả báo cáo DT/CP/LN (T9–T11/2026): +1 hợp đồng không dự án, +${result.invoices} hóa đơn, +${result.expenses} khoản chi ` +
      `(2 khoản thiếu CC), ${result.planLines} dòng Kế hoạch (T10 thiếu CC03).`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
