import type { Prisma } from "@prisma/client";
import { PROJECT_CODE_KEY } from "@/lib/projects/project-code-model";
import type { ProjectCodeStore } from "@/lib/projects/project-code-change";

// Store Prisma cho lõi đổi mã dự án (OGS-115) — CHỈ dùng trong db.$transaction (interactive). Không "server-only" để test trên
// Postgres thật (project-code-change.db.test.ts) gọi được. Bộ đếm PRJ nâng bằng GREATEST như đổi Mã KH (OGS-93) / nhập dự án
// (OGS-112): không bao giờ hạ; bộ đếm chưa có → tạo bằng số PRJ lớn nhất đang có của space.

export function prismaProjectCodeStore(tx: Prisma.TransactionClient): ProjectCodeStore {
  return {
    findProject: (id) => tx.spaceProject.findUnique({ where: { id }, select: { id: true, spaceId: true, name: true, projectCode: true } }),
    findCodeHolder: (spaceId, code, exceptId) =>
      tx.spaceProject.findFirst({
        where: { spaceId, projectCode: { equals: code, mode: "insensitive" }, id: { not: exceptId } },
        select: { id: true, name: true },
      }),
    updateCode: async (id, code) => {
      await tx.spaceProject.update({ where: { id }, data: { projectCode: code } });
    },
    raiseProjectCounter: async (spaceId) => {
      const key = PROJECT_CODE_KEY;
      const pattern = `^${key}[0-9]+$`;
      await tx.$executeRaw`
        INSERT INTO "crm_code_counter" ("spaceId", "key", "value", "updatedAt")
        VALUES (
          ${spaceId}, ${key},
          COALESCE((SELECT MAX(CAST(substr("projectCode", ${key.length + 1}::int) AS BIGINT))::int FROM "space_project"
                    WHERE "spaceId" = ${spaceId} AND "projectCode" ~ ${pattern}), 0),
          now()
        )
        ON CONFLICT ("spaceId", "key") DO UPDATE SET "value" = GREATEST("crm_code_counter"."value", EXCLUDED."value"), "updatedAt" = now()`;
    },
    logChange: async (entry) => {
      await tx.spaceProjectCodeLog.create({ data: entry });
    },
  };
}
