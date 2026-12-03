import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActiveRouteSession } from "@/lib/require-auth";
import { rateLimitApi } from "@/lib/rate-limit";

// Cập nhật lastSeen (presence). Chỉ user còn tồn tại và chưa bị khoá (JWT không bị thu hồi khi khoá).
export async function POST() {
  const session = await getActiveRouteSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Rate limit: 100 requests/min per user
  const { success } = await rateLimitApi(session.user.id);
  if (!success) return NextResponse.json({ error: "Rate limited" }, { status: 429 });

  await db.user.update({
    where: { id: session.user.id },
    data: { lastSeen: new Date() },
  });

  return NextResponse.json({ ok: true });
}
