"use server";

import { requireAuth } from "@/lib/require-auth";
import { disconnectGoogleAccount, googleAccountEmail } from "@/lib/google/account";
import { googleConfig } from "@/lib/google/config";
import type { GoogleStatus } from "@/lib/time-block-types";

// Kết nối Google của CHÍNH người gọi (tự tạo Google Meet cho sự kiện Calendar — src/lib/google/).
// Kết nối: GET /api/google/connect (popup OAuth). Ở đây: đọc trạng thái + ngắt kết nối.

export async function getGoogleStatus(): Promise<GoogleStatus> {
  const session = await requireAuth();
  if (!googleConfig()) return { configured: false, email: null };
  return { configured: true, email: await googleAccountEmail(session.user.id) };
}

export async function disconnectGoogle(): Promise<GoogleStatus> {
  const session = await requireAuth();
  await disconnectGoogleAccount(session.user.id);
  return { configured: googleConfig() !== null, email: null };
}
