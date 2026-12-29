import "server-only";
import { db } from "@/lib/db";
import { CONNECTOR_APP } from "@/lib/mcp/connector-app-model";
import { currentMcpApp } from "@/lib/mcp/context";
import { CREATED_VIA_FIELD } from "@/lib/work-item-source-model";

/**
 * OGS-348: việc vừa tạo qua kết nối AI → 1 dòng lịch sử "Nguồn tạo" (Claude / ChatGPT / Kết nối AI) — chi tiết việc đọc lại ở
 * lib/work-item-source.ts. Lỗi ghi lịch sử không làm hỏng việc đã tạo.
 */
export async function logCreatedViaConnector(workItemId: string, userId: string): Promise<void> {
  try {
    await db.taskActivity.create({ data: { workItemId, userId, field: CREATED_VIA_FIELD, newValue: currentMcpApp() ?? CONNECTOR_APP.unknown } });
  } catch (err) {
    console.error("[mcp] không ghi được nguồn tạo việc", err);
  }
}
