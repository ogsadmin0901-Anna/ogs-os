-- Ogs OS — OGS-134 (CRM-14): Brief khách hàng (khối đầu tab Tổng quan) + lịch sử phiên bản.
-- Phát hành tự chạy file này 1 lần SAU `prisma db push`. db push đã tạo 2 bảng từ prisma/schema.prisma (CrmCustomerBrief,
-- CrmCustomerBriefVersion) → mọi lệnh dưới đây chỉ là lưới an toàn: IF NOT EXISTS, đúng tên Prisma đặt (db push sau đó không thấy lệch).
-- Chạy lại nhiều lần vẫn an toàn. KHÔNG đụng crm_customer.notes (Notes cũ giữ nguyên).

CREATE TABLE IF NOT EXISTS "crm_customer_brief" (
    "id" VARCHAR(30) NOT NULL,
    "customerId" VARCHAR(30) NOT NULL,
    "content" TEXT NOT NULL,
    "currentVersionId" VARCHAR(30),
    "updatedById" VARCHAR(30),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "crm_customer_brief_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "crm_customer_brief_version" (
    "id" VARCHAR(30) NOT NULL,
    "briefId" VARCHAR(30) NOT NULL,
    "versionNo" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "createdById" VARCHAR(30),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "restoredFromVersionNo" INTEGER,
    CONSTRAINT "crm_customer_brief_version_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "crm_customer_brief_customerId_key" ON "crm_customer_brief"("customerId");
CREATE INDEX IF NOT EXISTS "crm_customer_brief_updatedById_idx" ON "crm_customer_brief"("updatedById");
CREATE INDEX IF NOT EXISTS "crm_customer_brief_version_createdById_idx" ON "crm_customer_brief_version"("createdById");
CREATE UNIQUE INDEX IF NOT EXISTS "crm_customer_brief_version_briefId_versionNo_key" ON "crm_customer_brief_version"("briefId", "versionNo");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_customer_brief_customerId_fkey') THEN
    ALTER TABLE "crm_customer_brief" ADD CONSTRAINT "crm_customer_brief_customerId_fkey"
      FOREIGN KEY ("customerId") REFERENCES "crm_customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_customer_brief_updatedById_fkey') THEN
    ALTER TABLE "crm_customer_brief" ADD CONSTRAINT "crm_customer_brief_updatedById_fkey"
      FOREIGN KEY ("updatedById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_customer_brief_version_briefId_fkey') THEN
    ALTER TABLE "crm_customer_brief_version" ADD CONSTRAINT "crm_customer_brief_version_briefId_fkey"
      FOREIGN KEY ("briefId") REFERENCES "crm_customer_brief"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_customer_brief_version_createdById_fkey') THEN
    ALTER TABLE "crm_customer_brief_version" ADD CONSTRAINT "crm_customer_brief_version_createdById_fkey"
      FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
