import { Prisma, PrismaClient } from "@prisma/client";
import {
  PRIVACY_READ_OPS,
  buildPrivacyIndex,
  mergeWhere,
  needsPrivacyScope,
  notificationPrivacyWhere,
  scopePrivateArgs,
  type PrivacyViewer,
} from "@/lib/private-work-model";
import { buildSoftDeleteIndex, detachDeletedRows, needsSoftDeleteScope, scopeSoftDeleteArgs } from "@/lib/soft-delete-model";
import { isIncludingDeleted } from "@/lib/soft-delete";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaBase: PrismaClient | undefined;
};

/**
 * Client gốc, KHÔNG lọc việc Riêng tư (OGS-175). Chỉ dùng cho việc hệ thống cần thấy mọi dòng (tìm id việc Riêng tư để ẩn thông báo…);
 * test rà (src/lib/private-work-audit.test.ts) giới hạn file được import. Code thường dùng `db`.
 */
export const dbUnscoped =
  globalForPrisma.prismaBase ??
  new PrismaClient({
    datasources: {
      db: {
        url: process.env.DATABASE_URL,
      },
    },
    // Connection pool: Prisma manages pool internally
    // For 50-100 users, limit pool size to prevent exhausting PostgreSQL connections
    // Default: num_physical_cpus * 2 + 1. Override via DATABASE_URL params:
    // ?connection_limit=20&pool_timeout=10
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

// ---------- Việc Riêng tư (OGS-175): 1 hàm lọc dùng chung cho MỌI truy vấn ----------
// Mọi truy vấn qua `db` (danh sách, lịch, tìm kiếm, số đếm, báo cáo, thông báo, export, API, agent, MCP…) đi qua scopePrivateArgs:
// việc Riêng tư chỉ người tạo thấy; agent / bot / MCP / connector không bao giờ thấy. Luật: src/lib/private-work-model.ts.
// Người xem lấy từ ngữ cảnh request (src/lib/private-work.ts — nạp động vì nó import auth, mà auth lại import `db`).

const privacyIndex = buildPrivacyIndex(Prisma.dmmf.datamodel.models);

// ---------- Xoá mềm (OGS-374): cùng client — việc / dự án đã xoá ẩn khỏi MỌI truy vấn ----------
// Luật: src/lib/soft-delete-model.ts. Trang Đã xoá / khôi phục / trang báo "Đã xoá" của CEO bỏ lọc qua runIncludingDeleted (src/lib/soft-delete.ts).
const softDeleteIndex = buildSoftDeleteIndex(Prisma.dmmf.datamodel.models);

type ViewerModule = { currentPrivacyViewer(): Promise<PrivacyViewer> };
let viewerModule: Promise<ViewerModule | null> | null = null;

async function resolveViewer(): Promise<PrivacyViewer> {
  // Ngoài Next (script tsx): module server-only ném lỗi → không xác định người xem → không thấy việc Riêng tư nào.
  viewerModule ??= import("@/lib/private-work").catch(() => null);
  const mod = await viewerModule;
  // Lỗi khác đã xử lý trong currentPrivacyViewer (ngoài request → "none"); lỗi nội bộ của Next được ném lại cho Next xử lý.
  return mod ? mod.currentPrivacyViewer() : { kind: "none" };
}

/** Id việc Riêng tư (và việc con trực tiếp) người xem KHÔNG được thấy — để ẩn thông báo cũ trỏ tới chúng. */
async function hiddenPrivateWorkIds(viewer: PrivacyViewer): Promise<string[]> {
  const where: Prisma.WorkItemWhereInput =
    viewer.kind === "user" ? { isPrivate: true, OR: [{ reporterId: null }, { reporterId: { not: viewer.userId } }] } : { isPrivate: true };
  const rows = await dbUnscoped.workItem.findMany({ where, select: { id: true, children: { select: { id: true } } } });
  return rows.flatMap((row) => [row.id, ...row.children.map((child) => child.id)]);
}

function withPrivateWorkScope(client: PrismaClient): PrismaClient {
  return client.$extends({
    name: "ogs-private-work",
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          let scoped = args as unknown;
          if (needsPrivacyScope(privacyIndex, model, operation, args)) {
            const viewer = await resolveViewer();
            let privacyScoped = scopePrivateArgs(privacyIndex, model, operation, args, viewer) as Record<string, unknown>;
            if (model === "Notification" && PRIVACY_READ_OPS.has(operation)) {
              const cond = notificationPrivacyWhere(await hiddenPrivateWorkIds(viewer));
              if (cond) privacyScoped = { ...privacyScoped, where: mergeWhere(privacyScoped.where, cond as Record<string, unknown>) };
            }
            scoped = privacyScoped;
          }
          if (!model || isIncludingDeleted() || !needsSoftDeleteScope(softDeleteIndex, model, operation, scoped)) {
            return query(scoped as typeof args);
          }
          const softScoped = scopeSoftDeleteArgs(softDeleteIndex, model, operation, scoped);
          const result = await query(softScoped as typeof args);
          return detachDeletedRows(softDeleteIndex, model, scoped, softScoped, result) as typeof result;
        },
      },
    },
  }) as unknown as PrismaClient;
}

export const db = globalForPrisma.prisma ?? withPrivateWorkScope(dbUnscoped);

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
  globalForPrisma.prismaBase = dbUnscoped;
}
