import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";
import { describeDb } from "../prisma/db-guard";
import { fakeFinanceSeedRefusal } from "../src/lib/finance/fake-seed-guard";
import { seedCompanyHub } from "../src/lib/company-hub/hub-seed";
import { saveCompanyInfo, saveMarketUpdate, saveTemplate, saveTraining, approveMarketUpdate } from "../src/lib/company-hub/hub-store";
import type { HubViewer } from "../src/lib/company-hub/hub-model";
import { humanUserWhere } from "../src/lib/system-users";

/**
 * Dữ liệu GIẢ cho Company Hub (OGS-34 AC7 — chụp ảnh 4 tab). Tên có chữ "(giả)", link là link mẫu không trỏ file thật.
 * Mỗi tab có ≥ 1 bản Nội bộ cốt lõi (kiểm AC1 / AC2), 1 link khác tên miền (cảnh báo "Link có thể hỏng"), Market Update có cả bản
 * Chờ duyệt và Đã duyệt. Kèm 3 bài hướng dẫn onboarding (seedCompanyHub).
 *
 *   node --import tsx scripts/seed-company-hub-fake.ts --confirm-fake-db
 *
 * Bắt buộc cờ --confirm-fake-db; từ chối khi NODE_ENV=production hoặc DB là ogs_os (src/lib/finance/fake-seed-guard.ts).
 * Đã có dữ liệu giả (tên "Hồ sơ năng lực OGS 2026 (giả)") → không tạo thêm. DB: DATABASE_URL từ môi trường / .env.local / .env.
 */

config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

const refusal = fakeFinanceSeedRefusal(process.argv.slice(2), process.env);
if (refusal) {
  console.error(`❌ seed-company-hub-fake: từ chối — ${refusal}.`);
  process.exit(1);
}

const db = new PrismaClient();
const MARKER = "Hồ sơ năng lực OGS 2026 (giả)";
const doc = (kind: "document" | "spreadsheets" | "presentation", id: string) => `https://docs.google.com/${kind}/d/1FAKE${id}xxxxxxxxxxxxxxxx/edit`;

async function main() {
  console.log(`DB: ${describeDb(process.env.DATABASE_URL)}`);
  await seedCompanyHub(db);
  if (await db.hubCompanyInfo.findFirst({ where: { name: MARKER }, select: { id: true } })) {
    console.log("✅ Đã có dữ liệu giả Company Hub — bỏ qua.");
    return;
  }
  // Owner phải là người thật (không phải admin hệ thống / bot) — như ô chọn Owner trên form.
  const owner = await db.user.findFirst({ where: { ...humanUserWhere(), locked: false }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!owner) throw new Error("Chưa có nhân viên nào (ngoài admin hệ thống / bot) — tạo 1 người dùng trước.");
  const ownerId = owner.id;
  const others = await db.user.findMany({ where: { ...humanUserWhere(), locked: false, id: { not: ownerId } }, take: 2, select: { id: true } });
  const owner2 = others[0]?.id ?? ownerId;
  const me: HubViewer = { userId: ownerId, canView: true, canManage: true, canViewCore: true, canDelete: true };

  // OGS-99: ô link cũ (url / notionUrl) → danh sách link nguồn (link đầu = "Mở nguồn").
  const withLinks = ({ url, notionUrl, ...rest }: { url?: unknown; notionUrl?: unknown } & Record<string, unknown>) => {
    const first = (url ?? notionUrl) as string | undefined;
    return { ...rest, links: first ? [{ url: first }] : [] };
  };

  // Company Info
  const infos = [
    { kind: "PROFILE", name: MARKER, url: doc("presentation", "PROFILE"), versionLabel: "v2026.1" },
    { kind: "PROFILE", name: "Company profile EN (giả)", url: doc("presentation", "PROFILEEN"), versionLabel: "v2026.1", sharingLevel: "SHAREABLE" },
    { kind: "LOGO", name: "Bộ logo OGS (giả)", url: "https://drive.google.com/drive/folders/1FAKELOGO", versionLabel: "2025", sharingLevel: "SHAREABLE" },
    { kind: "CREDENTIAL", name: "Case study Skincare (giả)", url: doc("presentation", "CASE1"), ownerId: owner2 },
    { kind: "MASTER_QUOTATION", name: "Master quotation 2026 — bảng giá gốc (giả)", url: doc("spreadsheets", "MQ"), versionLabel: "v3", sharingLevel: "CORE_INTERNAL" },
    { kind: "OTHER", name: "Brand guideline bản cũ (giả)", url: "https://dropbox.com/s/fake-guideline.pdf" },
  ];
  // OGS-207: Nhóm (bắt buộc) + Bộ phận cho dữ liệu giả.
  const infoGroup: Record<string, string> = { PROFILE: "company_profile", LOGO: "brand", CREDENTIAL: "company_profile", MASTER_QUOTATION: "company_profile", OTHER: "brand" };
  for (const i of infos) await saveCompanyInfo(db, me, withLinks({ ownerId, groupKey: infoGroup[i.kind], department: i.kind === "MASTER_QUOTATION" ? "ceo" : "all", ...i }));

  // Templates & SOP
  const templates = [
    { name: "Báo giá Livestream TikTok (giả)", kind: "QUOTE", serviceGroup: "Livestream", status: "ACTIVE", url: doc("spreadsheets", "Q1"), versionLabel: "v1", lastReviewedAt: "2026-11-20" },
    { name: "Hợp đồng dịch vụ chuẩn (giả)", kind: "CONTRACT", serviceGroup: "Chung", status: "ACTIVE", url: doc("document", "HD1"), versionLabel: "v4", lastReviewedAt: "2026-10-05", ownerId: owner2 },
    { name: "Phụ lục KPI (giả)", kind: "ANNEX", serviceGroup: "Booking KOC", status: "DRAFT", url: doc("document", "PL1") },
    { name: "Biên bản nghiệm thu (giả)", kind: "ACCEPTANCE", serviceGroup: "Chung", status: "ACTIVE", url: "https://www.notion.so/ogs/BBNT-fake" },
    { name: "SOP nhận brief khách (giả)", kind: "SOP", serviceGroup: "Booking KOC", status: "ACTIVE", url: doc("document", "SOP1"), versionLabel: "v2", lastReviewedAt: "2026-12-01" },
    { name: "Công thức định giá gói (giả)", kind: "QUOTE", serviceGroup: "Livestream", status: "ACTIVE", url: doc("spreadsheets", "PRICE"), versionLabel: "v7", sharingLevel: "CORE_INTERNAL" },
    { name: "Báo giá cũ 2024 (giả)", kind: "QUOTE", serviceGroup: "Livestream", status: "RETIRED", url: "https://example.com/old-quote.xlsx" },
  ];
  for (const tpl of templates) {
    const { id } = await saveTemplate(db, me, withLinks({ ownerId, groupKey: tpl.kind === "SOP" ? "sop_ops" : "quote_contract", department: "commercial", ...tpl }));
    // 1 mẫu có thêm 2 phiên bản để xem danh sách phiên bản.
    if (tpl.versionLabel === "v4") {
      await saveTemplate(db, me, withLinks({ id, ownerId, groupKey: "quote_contract", department: "commercial", ...tpl, versionLabel: "v5", url: doc("document", "HD2") }));
      await saveTemplate(db, me, withLinks({ id, ownerId, groupKey: "quote_contract", department: "commercial", ...tpl, versionLabel: "v6", url: doc("document", "HD3") }));
    }
  }

  // Training & Reference (3 bài onboarding đã có từ seedCompanyHub)
  const roles = await db.role.findMany({ where: { key: { in: ["sale", "dev", "operation"] } }, select: { id: true, key: true } });
  const roleId = (key: string) => roles.filter((r) => r.key === key).map((r) => r.id);
  const trainings = [
    { topic: "Quy trình chăm khách sau bán (giả)", kind: "DOC", roleIds: roleId("sale"), url: "https://www.notion.so/ogs/cham-khach-fake" },
    { topic: "Bài test sản phẩm Skincare (giả)", kind: "TEST", roleIds: roleId("sale"), url: "https://docs.google.com/forms/d/1FAKEFORM/viewform" },
    { topic: "Quy ước đặt tên nhánh Git (giả)", kind: "DOC", roleIds: roleId("dev"), content: "# Đặt tên nhánh\n- `ai/<MÃ>` cho việc của agent\n- `feat/<tên>` cho tính năng" },
    { topic: "Checklist ca live (giả)", kind: "DOC", roleIds: [...roleId("operation"), ...roleId("sale")], content: "1. Kiểm tra đèn, mic\n2. Mở **kịch bản**\n3. Check-in trên Ogs OS" },
    { topic: "Văn hoá OGS (giả)", kind: "DOC", roleIds: [], url: doc("presentation", "CULTURE"), inOnboarding: true, onboardingOrder: 4 },
    { topic: "Cách tính hoa hồng nội bộ (giả)", kind: "DOC", roleIds: roleId("sale"), content: "# Bí mật\nChỉ cấp quản lý.", sharingLevel: "CORE_INTERNAL" },
  ];
  for (const tr of trainings) await saveTraining(db, me, withLinks({ groupKey: tr.kind === "TEST" ? "ecom_training" : "reference", ...tr }));

  // Market Update
  const notion = (slug: string) => `https://www.notion.so/ogs/${slug}`;
  const updates: { approve: boolean; data: Record<string, unknown> }[] = [
    { approve: true, data: { issueDate: "2026-12-08", topic: "Shopee tăng phí cố định ngành Beauty (giả)", category: "SHOPEE", source: "Shopee Seller Center", effectiveDate: "2027-01-01", impact: "Biên lợi nhuận giảm ~1%", followUp: "Cập nhật báo giá Livestream", notionUrl: notion("2026-12-08-shopee") } },
    { approve: true, data: { issueDate: "2026-11-15", topic: "Shopee đổi luật voucher (giả)", category: "SHOPEE", source: "Tin sàn", notionUrl: notion("2026-11-15-shopee") } },
    { approve: true, data: { issueDate: "2026-12-05", topic: "TikTok Shop siết nội dung live (giả)", category: "TIKTOK", source: "TikTok Academy", impact: "Kịch bản live phải duyệt lại", followUp: "Sửa SOP ca live", notionUrl: notion("2026-12-05-tiktok") } },
    { approve: true, data: { issueDate: "2026-12-01", topic: "Chuẩn đo GMV mới (giả)", category: "METRIC", notionUrl: notion("2026-12-01-metric") } },
    { approve: true, data: { issueDate: "2026-11-28", topic: "Công cụ AI viết caption (giả)", category: "AI", notionUrl: notion("2026-11-28-ai") } },
    { approve: true, data: { issueDate: "2026-11-20", topic: "Thuế hàng nhập TMĐT (giả)", category: "CROSS_BORDER", effectiveDate: "2027-02-01", notionUrl: notion("2026-11-20-cb") } },
    { approve: true, data: { issueDate: "2026-11-10", topic: "Xu hướng skincare Tết (giả)", category: "SKINCARE", notionUrl: notion("2026-11-10-skin") } },
    { approve: true, data: { issueDate: "2026-11-05", topic: "Sức mua quý IV (giả)", category: "MACRO", notionUrl: notion("2026-11-05-macro") } },
    { approve: true, data: { issueDate: "2026-11-03", topic: "Đối thủ mở studio live (giả)", category: "MICRO", notionUrl: notion("2026-11-03-micro") } },
    { approve: false, data: { issueDate: "2026-12-09", topic: "TikTok thử nghiệm phí mới (giả, chờ duyệt)", category: "TIKTOK", source: "Tin đồn", notionUrl: notion("2026-12-09-tiktok") } },
    { approve: true, data: { issueDate: "2026-12-07", topic: "Giá chốt với đối tác lớn (giả)", category: "MICRO", notionUrl: notion("2026-12-07-core"), sharingLevel: "CORE_INTERNAL" } },
    // OGS-99: bản tin có nội dung đọc ngay trên OS + nhiều link (Drive, web sàn).
    {
      approve: true,
      data: {
        issueDate: "2026-12-10",
        topic: "Shopee đổi biểu phí vận chuyển (giả)",
        category: "SHOPEE",
        source: "Shopee Seller Center",
        content: "<h2>Tóm tắt</h2><p>Phí vận chuyển tăng <strong>2%</strong> từ 01/01.</p><ul><li><p>Cập nhật báo giá</p></li><li><p>Báo khách</p></li></ul>",
        links: [
          { url: "https://drive.google.com/drive/folders/1FAKEMARKET", label: "Thư mục tài liệu" },
          { url: "https://banhang.shopee.vn/edu/article/fake", label: "Thông báo của Shopee" },
        ],
      },
    },
  ];
  for (const u of updates) {
    const marketGroup = ({ SHOPEE: "shopee", TIKTOK: "tiktok", METRIC: "metric", AI: "ai" } as Record<string, string>)[String(u.data.category)] ?? "others";
    const { id } = await saveMarketUpdate(db, me, withLinks({ groupKey: marketGroup, department: "commercial", ...u.data }));
    if (u.approve) await approveMarketUpdate(db, me, id);
  }
  console.log(`✅ Company Hub (giả): ${infos.length} tài liệu công ty, ${templates.length} mẫu, ${trainings.length} bài đào tạo, ${updates.length} bản tin.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
