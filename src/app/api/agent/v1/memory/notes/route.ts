import { agentRoute, readJson } from "@/lib/agent/api";
import { createAgentNote } from "@/lib/corp-memory/agent";

// Bộ nhớ công ty — agent GHI ngữ cảnh làm việc (spec § Bổ sung 2026-11-18). src/lib/corp-memory/notes.ts + agent.ts.
// POST /api/agent/v1/memory/notes { task: "KEY-12", kind: "spec" | "code" | "review" | "test" | "research" | "decision" | "summary",
//   title (≤ 120), contentMd (≤ 3000) } → { path, section, archived }
//   Ghi vào thư mục dự án chứa việc → "<Sản phẩm của việc>/Theo space/<KEY> <tên>" (việc không dự án — owner 2026-11-21) → thư mục
//   space của việc "Theo space/<KEY> <tên>" → không có chỗ: 409. Hai thư mục space chỉ người / bot đọc được space thấy; không bao giờ ghi
//   vào thư mục sản phẩm trần / gốc công ty (ai cũng thấy). File theo kind: Spec &
//   quyết định.md (spec, decision) · Code & kiến trúc.md (code, review) · Kiểm thử.md (test) · Nghiên cứu.md (research) · Tổng kết
//   việc.md (summary — Agent PO viết khi việc dây chuyền Xong, hàng việc: GET /memory/summaries). Mỗi việc + kind 1 mục — ghi lại
//   thì THAY mục cũ, mục mới lên đầu; file > 40 000 ký tự → mục cũ nhất sang "Lưu trữ/<tên file>". 30 ghi chú / bot / giờ (429).
//   Chỉ việc bot xem được.
export const POST = agentRoute(async ({ session, request }) => createAgentNote(session, await readJson(request)));
