import { config } from "dotenv";
import { PrismaClient, type CommerceCreatorStatus, type Prisma } from "@prisma/client";
import { describeDb } from "../prisma/db-guard";
import { fakeFinanceSeedRefusal } from "../src/lib/finance/fake-seed-guard";
import { seedCommerce } from "../src/lib/commerce/commerce-seed";
import { CREATOR_STATUSES } from "../src/lib/commerce/creator-booking-model";
import { vnToday } from "../src/lib/calendar-time";

/**
 * Dữ liệu GIẢ cho Commerce Operations (OGS-82 AC1–AC7) — tab Affiliate / KOL / UGC và Video Booking. Tên có chữ "giả", số tiền tròn.
 *   KOL (6 thẻ, mỗi cột 1 thẻ, kèm lịch sử chuyển cột từ Brief):
 *   - "Creator giả · Sample 3tr" (phí 3.000.000, cột Sample) và "Creator giả · Duyệt 5tr" (phí 5.000.000, cột Duyệt) → Chi phí đã duyệt
 *     = 5.000.000 với người có finance.view (AC3).
 *   - "Creator giả · Đăng thiếu link" (cột Đăng, chưa có link bài) → cờ "Thiếu link bài" (AC2).
 *   Video (4 video):
 *   - "Video giả · v1 duyệt, v2 chờ": v1 Đã duyệt (khoá), v2 Chờ duyệt → 2 vòng (AC4). Người duyệt = người dùng đầu tiên.
 *   - "Video giả · Quota 0": quota sửa 0, v1 Cần sửa, v2 Chờ duyệt → cờ "Vượt quota sửa" (AC5).
 *   - "Video giả · Brief" (chưa có người duyệt → khoá nút gửi bản), "Video giả · Đã bàn giao".
 * Dự án giả do script tạo được gán người phụ trách = người dùng thứ 2 (thấy phí dù không có finance.view).
 *
 *   node --import tsx scripts/seed-commerce-kol-video-fake.ts --confirm-fake-db
 *
 * Bắt buộc cờ --confirm-fake-db; từ chối khi NODE_ENV=production hoặc DB là ogs_os (src/lib/finance/fake-seed-guard.ts — dùng chung).
 * Đã có dữ liệu giả ("Creator giả · Duyệt 5tr") → không tạo thêm. DB: DATABASE_URL từ môi trường / .env.local / .env.
 */

config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

const refusal = fakeFinanceSeedRefusal(process.argv.slice(2), process.env);
if (refusal) {
  console.error(`❌ seed-commerce-kol-video-fake: từ chối — ${refusal}.`);
  process.exit(1);
}

const db = new PrismaClient();
type Tx = Prisma.TransactionClient;

const MILLION = 1_000_000;

/** Ngày giờ VN hôm nay ± n ngày → Date cho cột @db.Date. */
function dayFromToday(n: number): Date {
  const d = new Date(`${vnToday()}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d;
}

async function ensureFakeCustomers(tx: Tx, createdById: string, ownerId: string) {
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
      (await tx.spaceProject.findFirst({ where: { spaceId: workSpace.id, name: projectName }, select: { id: true, ownerId: true } })) ??
      (await tx.spaceProject.create({ data: { spaceId: workSpace.id, name: projectName, createdById, goalNote: "Dữ liệu giả Commerce" }, select: { id: true, ownerId: true } }));
    if (!project.ownerId) await tx.spaceProject.update({ where: { id: project.id }, data: { ownerId } });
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

interface FakeCard {
  name: string;
  link: number;
  status: CommerceCreatorStatus;
  fee: number | null;
  commission: number | null;
  postUrl: string | null;
}

const CARDS: FakeCard[] = [
  { name: "Creator giả · Brief", link: 0, status: "BRIEF", fee: null, commission: null, postUrl: null },
  { name: "Creator giả · Shortlist", link: 1, status: "SHORTLIST", fee: null, commission: 8, postUrl: null },
  { name: "Creator giả · Sample 3tr", link: 0, status: "SAMPLE", fee: 3 * MILLION, commission: null, postUrl: null },
  { name: "Creator giả · Duyệt 5tr", link: 0, status: "APPROVED", fee: 5 * MILLION, commission: 10, postUrl: null },
  { name: "Creator giả · Đăng thiếu link", link: 0, status: "POSTED", fee: null, commission: null, postUrl: null },
  { name: "Creator giả · Báo cáo", link: 1, status: "REPORTED", fee: null, commission: null, postUrl: "https://www.tiktok.com/@creator-gia/video/1" },
];

async function main() {
  console.log(`→ DB: ${describeDb(process.env.DATABASE_URL)}`);
  await seedCommerce(db);
  if (await db.commerceCreatorBooking.findFirst({ where: { creatorName: "Creator giả · Duyệt 5tr" }, select: { id: true } })) {
    console.log("✅ Đã có dữ liệu giả KOL / Video (Creator giả · Duyệt 5tr) — không tạo thêm.");
    return;
  }
  const people = await db.user.findMany({ where: { locked: false, role: { not: "SYSTEM" } }, select: { id: true }, orderBy: { createdAt: "asc" }, take: 3 });
  if (people.length === 0) throw new Error("Chưa có người dùng nào — tạo người dùng trước.");
  const person = (i: number) => people[i % people.length].id;
  const by = person(0);

  await db.$transaction(
    async (tx) => {
      const links = await ensureFakeCustomers(tx, by, person(1));
      for (const [i, c] of CARDS.entries()) {
        const card = await tx.commerceCreatorBooking.create({
          data: {
            customerId: links[c.link].customerId,
            projectId: links[c.link].projectId,
            picUserId: person(i),
            creatorName: c.name,
            contact: "Zalo 09xx giả",
            product: "Sản phẩm giả 01",
            deliverables: "1 video TikTok 30s + 3 story",
            sampleQty: 2,
            sampleSentAt: CREATOR_STATUSES.indexOf(c.status) >= 2 ? dayFromToday(-10) : null,
            sampleReceivedAt: CREATOR_STATUSES.indexOf(c.status) >= 2 ? dayFromToday(-8) : null,
            approvedAt: CREATOR_STATUSES.indexOf(c.status) >= 3 ? dayFromToday(-5) : null,
            feeVnd: c.fee,
            commissionPct: c.commission,
            usageRights: "Dùng lại nội dung 3 tháng trên kênh của khách",
            postUrl: c.postUrl,
            status: c.status,
            sortOrder: 0,
            createdById: by,
          },
          select: { id: true },
        });
        // Lịch sử: đi từng cột từ Brief tới cột hiện tại.
        const steps = CREATOR_STATUSES.slice(0, CREATOR_STATUSES.indexOf(c.status) + 1);
        for (let k = 1; k < steps.length; k++) {
          await tx.commerceCreatorStatusLog.create({ data: { bookingId: card.id, fromStatus: steps[k - 1], toStatus: steps[k], userId: by } });
        }
      }

      const reviewer = by;
      const mk = (link: number, data: Omit<Prisma.CommerceVideoBookingUncheckedCreateInput, "customerId" | "projectId" | "createdById">) =>
        tx.commerceVideoBooking.create({
          data: { ...data, customerId: links[link].customerId, projectId: links[link].projectId, createdById: by },
          select: { id: true },
        });
      const v1 = await mk(0, {
        title: "Video giả · v1 duyệt, v2 chờ",
        brief: "Video giới thiệu sản phẩm giả 01",
        format: "9:16 · 30s",
        channel: "TikTok",
        outputQty: 3,
        revisionQuota: 2,
        shotList: "Cảnh 1: mở hộp\nCảnh 2: dùng thử",
        dueDate: dayFromToday(3),
        reviewerUserId: reviewer,
        picUserId: person(1),
        usageRights: "Khách dùng 6 tháng",
        status: "PENDING_REVIEW",
      });
      await tx.commerceVideoVersion.createMany({
        data: [
          { videoId: v1.id, versionNo: 1, fileUrl: "https://drive.google.com/file/d/video-gia-v1", note: "Bản đầu", submittedById: by, reviewStatus: "APPROVED", reviewedById: reviewer, reviewedAt: new Date(), reviewNote: "Ổn" },
          { videoId: v1.id, versionNo: 2, fileUrl: "https://drive.google.com/file/d/video-gia-v2", note: "Bản 16:9 thêm", submittedById: by, reviewStatus: "PENDING" },
        ],
      });
      const v2 = await mk(1, {
        title: "Video giả · Quota 0",
        format: "1:1 · 15s",
        channel: "Facebook",
        outputQty: 1,
        revisionQuota: 0,
        dueDate: dayFromToday(7),
        reviewerUserId: reviewer,
        picUserId: person(2),
        status: "PENDING_REVIEW",
      });
      await tx.commerceVideoVersion.createMany({
        data: [
          { videoId: v2.id, versionNo: 1, fileUrl: "https://drive.google.com/file/d/video-gia-q0-v1", submittedById: by, reviewStatus: "CHANGES_REQUESTED", reviewedById: reviewer, reviewedAt: new Date(), reviewNote: "Đổi nhạc" },
          { videoId: v2.id, versionNo: 2, fileUrl: "https://drive.google.com/file/d/video-gia-q0-v2", submittedById: by, reviewStatus: "PENDING" },
        ],
      });
      await mk(0, { title: "Video giả · Brief", brief: "Chưa chọn người duyệt", channel: "YouTube Shorts", dueDate: dayFromToday(5), picUserId: person(0), status: "BRIEF" });
      const v4 = await mk(1, { title: "Video giả · Đã bàn giao", channel: "TikTok", dueDate: dayFromToday(-1), reviewerUserId: reviewer, picUserId: person(1), status: "DELIVERED" });
      await tx.commerceVideoVersion.create({
        data: { videoId: v4.id, versionNo: 1, fileUrl: "https://drive.google.com/file/d/video-gia-done", submittedById: by, reviewStatus: "APPROVED", reviewedById: reviewer, reviewedAt: new Date() },
      });
    },
    { timeout: 60_000 },
  );
  console.log(`✅ Đã tạo ${CARDS.length} thẻ creator giả + 4 video giả. Mở /commerce?tab=kol và /commerce?tab=video.`);
}

main()
  .catch((err) => {
    console.error("❌ seed-commerce-kol-video-fake lỗi:", err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
