import { agentRoute } from "@/lib/agent/api";
import { getCorpMemoryForAgent } from "@/lib/corp-memory/agent";

// Bộ nhớ công ty (Công ty → Sản phẩm → Dự án — docs/superpowers/specs/2026-11-18-corp-memory-design.md), bot CHỈ ĐỌC.
// GET /api/agent/v1/memory/corp?task=KEY-12
//   → { task, files: [{ path, name, summary, contentMd, updatedAt, level, truncated }], truncated, omitted: [path],
//       index: [{ path, summary, updatedAt, level, archived }] }
//   files: dự án chứa việc (việc → Epic → dự án) → space của việc ("Theo space/<KEY> <tên>") → sản phẩm → công ty (việc không dự án:
//   sản phẩm của việc (kể cả "<Sản phẩm>/Theo space/<space>" bot đọc được) → space → công ty, owner 2026-11-21), mới sửa trước, tổng
//   ≤ ~60 000 ký tự (file dở bị cắt có đánh dấu, file sau bỏ → omitted); thư mục "Lưu trữ" không nạp. index = mục lục mọi file các tầng
//   (kể cả Lưu trữ). Thư mục bot không được thấy (dự án / space bot không đọc được — lib/corp-memory/visibility.ts) không có ở đâu cả.
//   Trước khi chọn file: "Tình hình hiện tại.md" (máy dựng từ dữ liệu OS) của dự án + sản phẩm của việc được làm mới nếu chưa có / cũ
//   hơn 6 giờ (lib/corp-memory/situation.ts — tối đa ~5 giây, lỗi bỏ qua).
// GET /api/agent/v1/memory/corp?task=KEY-12&path=<path trong index> → { task, file } đầy đủ 1 file.
// Việc phải bot xem được (cùng luật đọc việc). Không đụng GET /memory (tìm kiến thức agent, nhận cùng tham số task).
export const GET = agentRoute(async ({ session, request }) => getCorpMemoryForAgent(session, request.nextUrl.searchParams));
