import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import { getActiveRouteSession } from "@/lib/require-auth";
import { canAccessChannel } from "@/lib/chat-access";
import { presignChatView } from "@/lib/chat-attachments-server";

// Xem / tải 1 tệp chat: GET /api/chat/attachments/<id>[?download=1].
// Cùng luật đọc tin nhắn (kênh PUBLIC → mọi người dùng đang hoạt động, PRIVATE / DM → thành viên) — kiểm MỖI lần, rồi
// chuyển hướng 302 tới link R2 ký ngắn hạn (≥ 60 phút; không stream qua Next → video tua được nhờ Range của R2).
// Không có quyền / không tồn tại → 404 như nhau (không lộ tệp có tồn tại hay không).

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Trình duyệt nhớ lượt chuyển hướng ngắn hơn hạn của link R2. */
const REDIRECT_CACHE = "private, max-age=300";

const notFound = () => new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getActiveRouteSession();
  if (!session) return new Response("Unauthorized", { status: 401, headers: { "cache-control": "no-store" } });

  const { id } = await params;
  if (!isId(id)) return notFound();
  const file = await db.chatAttachment.findUnique({
    where: { id },
    select: { channelId: true, fileKey: true, fileName: true, mimeType: true },
  });
  if (!file || !(await canAccessChannel(file.channelId, session.user.id))) return notFound();

  const download = req.nextUrl.searchParams.get("download") === "1";
  const location = await presignChatView(file, download);
  return new Response(null, { status: 302, headers: { location, "cache-control": REDIRECT_CACHE } });
}
