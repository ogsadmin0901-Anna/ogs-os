import { getActiveRouteSession } from "@/lib/require-auth";
import { webPushPublicKey } from "@/lib/push/web-push";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Khoá công khai VAPID cho trình duyệt đăng ký Web Push (OGS-266). Đọc process.env.VAPID_* lúc chạy — KHÔNG dùng NEXT_PUBLIC_
 * (bị gói vào lúc build, CI không có env máy chủ). Cần đăng nhập. Thiếu 1 trong 3 biến → { configured: false, publicKey: null }
 * (thẻ "Thông báo trên điện thoại" hiện "Máy chủ chưa bật thông báo đẩy", nút Bật bị khoá).
 */
export async function GET() {
  const session = await getActiveRouteSession();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const publicKey = webPushPublicKey();
  return Response.json(
    { configured: publicKey !== null, publicKey },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
