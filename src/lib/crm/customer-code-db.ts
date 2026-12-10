import "server-only";
import type { Prisma } from "@prisma/client";
import { CUSTOMER_CODE_KEY } from "@/lib/crm/codes";
import type { CustomerCodeStore } from "@/lib/crm/customer-code-change";

// Store Prisma cho lõi đổi Mã KH (OGS-93) — CHỈ dùng trong db.$transaction (interactive). Bộ đếm CUS nâng bằng GREATEST
// như nhập SALES Sheet (OGS-91): không bao giờ hạ; bộ đếm chưa có → tạo bằng số CUS lớn nhất đang có.

export function prismaCustomerCodeStore(tx: Prisma.TransactionClient): CustomerCodeStore {
  return {
    findCustomer: (id) => tx.crmCustomer.findUnique({ where: { id }, select: { id: true, spaceId: true, name: true, code: true } }),
    findCodeHolder: (spaceId, code, exceptId) =>
      tx.crmCustomer.findFirst({
        where: { spaceId, code: { equals: code, mode: "insensitive" }, id: { not: exceptId } },
        select: { id: true, name: true },
      }),
    updateCode: async (id, code) => {
      await tx.crmCustomer.update({ where: { id }, data: { code } });
    },
    raiseCustomerCounter: async (spaceId) => {
      const key = CUSTOMER_CODE_KEY;
      const pattern = `^${key}[0-9]+$`;
      await tx.$executeRaw`
        INSERT INTO "crm_code_counter" ("spaceId", "key", "value", "updatedAt")
        VALUES (
          ${spaceId}, ${key},
          COALESCE((SELECT MAX(CAST(substr("code", ${key.length + 1}::int) AS BIGINT))::int FROM "crm_customer"
                    WHERE "spaceId" = ${spaceId} AND "code" ~ ${pattern}), 0),
          now()
        )
        ON CONFLICT ("spaceId", "key") DO UPDATE SET "value" = GREATEST("crm_code_counter"."value", EXCLUDED."value"), "updatedAt" = now()`;
    },
    logChange: async (entry) => {
      await tx.customerChangeLog.create({ data: entry });
    },
  };
}
