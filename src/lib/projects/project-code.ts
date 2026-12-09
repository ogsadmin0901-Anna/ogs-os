import "server-only";
import type { Prisma } from "@prisma/client";
import { formatProjectCode, PROJECT_CODE_KEY } from "@/lib/projects/project-code-model";

/** Số lần thử tối đa khi số vừa cấp đã có dự án dùng (mã đặt tay / dữ liệu chép từ nơi khác). */
const PROJECT_CODE_ATTEMPTS = 50;

/**
 * Mã dự án mới kế tiếp "PRJ007" (OGS-35 PRJ-01) — dùng chung cho "Tạo dự án" và bàn giao deal Won tạo dự án mới. Gọi trong transaction
 * tạo dự án. Bộ đếm crm_code_counter (space, "PRJ") CHỈ TĂNG (xoá dự án không trả số); tăng bằng 1 lệnh UPSERT (khoá dòng tới hết
 * transaction) nên 2 người tạo cùng lúc không trùng. Chưa có bộ đếm (space mới / chưa chạy file SQL) → bắt đầu từ số PRJ lớn nhất của space.
 */
export async function nextProjectCode(tx: Prisma.TransactionClient, spaceId: string): Promise<string> {
  const key = PROJECT_CODE_KEY;
  const pattern = `^${key}[0-9]+$`;
  for (let i = 0; i < PROJECT_CODE_ATTEMPTS; i++) {
    const rows = await tx.$queryRaw<{ value: number }[]>`
      INSERT INTO "crm_code_counter" ("spaceId", "key", "value", "updatedAt")
      VALUES (
        ${spaceId}, ${key},
        COALESCE((SELECT MAX(CAST(substr("projectCode", ${key.length + 1}::int) AS BIGINT))::int FROM "space_project"
                  WHERE "spaceId" = ${spaceId} AND "projectCode" ~ ${pattern}), 0) + 1,
        now()
      )
      ON CONFLICT ("spaceId", "key") DO UPDATE SET "value" = "crm_code_counter"."value" + 1, "updatedAt" = now()
      RETURNING "value"`;
    const code = formatProjectCode(Number(rows[0].value));
    const taken = await tx.spaceProject.findFirst({ where: { spaceId, projectCode: code }, select: { id: true } });
    if (!taken) return code;
  }
  throw new Error("Không cấp được mã dự án — thử lại");
}
