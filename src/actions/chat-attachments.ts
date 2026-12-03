"use server";

import { z } from "zod";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { rateLimit } from "@/lib/rate-limit";
import { parseInput } from "@/lib/validations/goal";
import { requireChannelAccess } from "@/lib/chat-access";
import { CHAT_KIND_MAX_BYTES, CHAT_MAX_ATTACHMENTS } from "@/lib/chat-attachments";
import { discardOwnChatUploads, presignChatUpload, type ChatUploadTicket } from "@/lib/chat-attachments-server";

// Tải tệp chat lên R2 bằng presigned PUT (xem lib/chat-attachments.ts). Chỉ ai GỬI được tin trong kênh (cùng luật đọc:
// PUBLIC → mọi người dùng, PRIVATE / DM → thành viên) mới xin được URL. Gắn tệp vào tin: sendMessage (actions/chat).

/** URL tải lên tối đa / user / phút. */
const UPLOAD_URL_RATE_LIMIT = 60;
const UPLOAD_URL_RATE_WINDOW_SECONDS = 60;

const requestSchema = z.object({
  fileName: z.string().trim().min(1, "Thiếu tên tệp").max(500, "Tên tệp quá dài"),
  fileSize: z.number().int("Dung lượng tệp không hợp lệ").min(1, "Tệp rỗng").max(CHAT_KIND_MAX_BYTES.VIDEO, "Tệp quá lớn"),
});

const discardSchema = z.array(z.string().min(1).max(500)).max(CHAT_MAX_ATTACHMENTS * 2);

/** Presigned PUT (15 phút) cho 1 tệp sắp gửi vào kênh `channelId`. */
export async function requestChatUpload(channelId: string, file: { fileName: string; fileSize: number }): Promise<ChatUploadTicket> {
  const session = await requireAuth();
  const input = parseInput(requestSchema, file);
  const channel = await requireChannelAccess(channelId, session.user.id);
  const limit = await rateLimit(`ratelimit:chat-upload:${session.user.id}`, UPLOAD_URL_RATE_LIMIT, UPLOAD_URL_RATE_WINDOW_SECONDS);
  if (!limit.success) throw new ActionError("Bạn tải tệp lên quá nhanh, vui lòng thử lại sau");
  return presignChatUpload(channel.id, session.user.id, input.fileName, input.fileSize);
}

/** Xoá các tệp đã tải lên nhưng không gửi (best-effort). Chỉ xoá tệp của chính mình, chưa gắn vào tin nào. */
export async function discardChatUploads(keys: string[]): Promise<void> {
  const session = await requireAuth();
  const list = parseInput(discardSchema, keys);
  await discardOwnChatUploads(session.user.id, list);
}
