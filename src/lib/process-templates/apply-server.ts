import "server-only";
import { db } from "@/lib/db";
import { seedProcessTemplates } from "@/lib/process-templates/seed";

let seeding: Promise<void> | null = null;

/**
 * Nạp mẫu quy trình (UGC Booking v1) 1 lần / lần khởi động server — bản phát hành không chạy prisma/seed.ts nên hộp "Áp mẫu quy trình"
 * tự lo. Chạy lại an toàn (src/lib/process-templates/seed.ts). Lỗi chỉ ghi log, lần sau thử lại.
 */
export function ensureProcessTemplatesSeeded(): Promise<void> {
  seeding ??= seedProcessTemplates(db)
    .then(() => undefined)
    .catch((err: unknown) => {
      console.error("[process-templates] nạp mẫu quy trình lỗi", err);
      seeding = null;
    });
  return seeding;
}
