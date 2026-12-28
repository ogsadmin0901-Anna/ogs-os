import "server-only";
import { currentAgentUserId, currentPersonUserId } from "@/lib/agent/context";
import { currentMcpClientName, currentMcpUserId } from "@/lib/mcp/context";
import { createdViaOf, type CreatedVia } from "@/lib/tasks/created-via-model";

// OGS-369 — Nguồn tạo của lần gọi hiện tại, đọc từ ngữ cảnh máy chủ (route agent / MCP / bot làm thay người). Cookie / header từ trình
// duyệt không đặt được các ngữ cảnh này → web / app luôn là "staff". Luật thuần: created-via-model.ts.

export function currentCreatedVia(): CreatedVia {
  const mcp = currentMcpUserId() !== undefined;
  return createdViaOf({
    agent: currentAgentUserId() !== undefined,
    person: currentPersonUserId() !== undefined,
    mcp,
    mcpClientName: mcp ? currentMcpClientName() : null,
  });
}
