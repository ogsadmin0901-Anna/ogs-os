import "server-only";
import { db } from "@/lib/db";
import { VIA_CLAUDE_FIELD } from "@/lib/mcp/via-claude";
import { CREATED_VIA_FIELD, creatorIdOf, isConnectorCreateLog, resolveCreationSource, type CreationSource } from "@/lib/work-item-source-model";

// OGS-348: đọc dữ liệu cho "Nguồn tạo" của 1 việc (luật thuần: work-item-source-model.ts). Gọi từ getWorkItem (actions/work-items.ts)
// SAU khi đã kiểm người xem đọc được việc — chỉ đọc, không sửa.

/** Số dòng "thao tác qua Claude" sớm nhất xét để tìm dòng tạo việc (dòng tạo luôn ghi ngay sau khi tạo). */
const CONNECTOR_LOGS_SCANNED = 3;

export async function loadCreationSource(item: { id: string; reporterId: string | null; createdAt: Date }): Promise<CreationSource | null> {
  const [earliestReporterChange, createdVia, connectorLogs] = await Promise.all([
    db.taskActivity.findFirst({ where: { workItemId: item.id, field: "reporterId" }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { oldValue: true } }),
    db.taskActivity.findFirst({ where: { workItemId: item.id, field: CREATED_VIA_FIELD }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { newValue: true } }),
    db.taskActivity.findMany({
      where: { workItemId: item.id, field: VIA_CLAUDE_FIELD },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: CONNECTOR_LOGS_SCANNED,
      select: { newValue: true },
    }),
  ]);
  const creatorId = creatorIdOf(item.reporterId, earliestReporterChange);
  const creator = creatorId
    ? await db.user.findUnique({ where: { id: creatorId }, select: { name: true, agentTokens: { select: { id: true }, take: 1 } } })
    : null;
  return resolveCreationSource({
    createdAt: item.createdAt,
    creator: creator ? { name: creator.name, isBot: creator.agentTokens.length > 0 } : null,
    createdVia: createdVia ? (createdVia.newValue ?? "") : null,
    legacyConnectorCreate: connectorLogs.some((row) => isConnectorCreateLog(row.newValue)),
  });
}
