"use server";

import { requireAuth } from "@/lib/require-auth";
import { resolveIssueCode, type IssueLinkResult } from "@/lib/chat/issue-link-server";

// Bấm mã việc trong tin chat (OGS-37) → trang việc. Không có việc → "notFound"; có mà không xem được → "forbidden" (spec mục 7 báo 2
// câu khác nhau). Không trả gì ngoài đường dẫn trang việc.

export async function resolveChatIssueLink(code: string): Promise<IssueLinkResult> {
  const session = await requireAuth();
  return resolveIssueCode(session, typeof code === "string" ? code.slice(0, 40) : "");
}
