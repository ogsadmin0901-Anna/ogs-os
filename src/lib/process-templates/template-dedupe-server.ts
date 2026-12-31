import "server-only";
import { db } from "@/lib/db";
import type { Ymd } from "@/lib/calendar-time";
import { ECOM_OPS_TEMPLATE_CODE, ECOM_OPS_TEMPLATE_NAME, applyPeriodKey } from "@/lib/ecom-ops/ecom-ops-model";

// OGS-215 — Mã mẫu trong khoá chống trùng "Nhãn|Sàn|Mã mẫu|Kỳ" của việc tạo từ mẫu (Áp mẫu, API tạo việc có template_code):
// "<mã mẫu>.<khoá bước>". Mẫu E-com: mã cố định "ECOM_OPS"; mẫu khác: "T-<id mẫu>". Kỳ theo chu kỳ của bước (applyPeriodKey):
// tuần → tuần ISO, tháng → YYYY-MM, còn lại → ngày bắt đầu (ngày campaign / live / sự kiện). Server-only.

/** Mã mẫu của 1 mẫu quy trình. */
export function templateCodeOf(template: { id: string; name: string }): string {
  return template.name === ECOM_OPS_TEMPLATE_NAME ? ECOM_OPS_TEMPLATE_CODE : `T-${template.id}`;
}

/** Kỳ của Mã mẫu "<mẫu>.<bước>" với ngày bắt đầu `start` — bước không tìm thấy → theo ngày bắt đầu. */
export async function templatePeriodFor(code: string, start: Ymd): Promise<string> {
  const dot = code.lastIndexOf(".");
  if (dot <= 0) return start;
  const prefix = code.slice(0, dot);
  const stepKey = code.slice(dot + 1);
  const template =
    prefix === ECOM_OPS_TEMPLATE_CODE
      ? { name: ECOM_OPS_TEMPLATE_NAME }
      : prefix.startsWith("T-")
        ? { id: prefix.slice(2) }
        : null;
  if (!template) return start;
  const step = await db.processTemplateStep.findFirst({
    where: { stepKey, version: { template, pending: false } },
    orderBy: { version: { version: "desc" } },
    select: { cycle: true },
  });
  return applyPeriodKey(step?.cycle, start);
}
