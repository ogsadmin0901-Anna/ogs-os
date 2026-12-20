// Ghi biên bản họp (OGS-165) — giao diện 2 dịch vụ ngoài: chép lời (soniox.ts) và viết biên bản (claude.ts). Xử lý nền (pipeline.ts)
// chỉ biết giao diện này → test thay bằng bản giả, đổi dịch vụ chép lời chỉ cần viết lại soniox.ts.
// Không "server-only" để test (node:test) nạp được; chỉ server import (đọc key từ env, không bao giờ gửi xuống trình duyệt).

export interface Transcriber {
  /** Chép lời file ở `audioUrl` (presigned GET) → bản chép lời. Lỗi → MeetingStepError (lý do hiện được cho người dùng). */
  transcribe(input: { audioUrl: string; referenceId: string }): Promise<string>;
}

export interface MinutesAi {
  /** 1 lượt hỏi → chữ trả về. Lỗi → MeetingStepError. */
  complete(input: { system: string; user: string }): Promise<string>;
}

/** Đọc env: rỗng / chỉ khoảng trắng = chưa cấu hình. */
export function envValue(name: string, env: Readonly<Record<string, string | undefined>> = process.env): string | null {
  const value = env[name]?.trim();
  return value ? value : null;
}

/** Tóm tắt lỗi HTTP để ghi log: chỉ mã + đoạn đầu nội dung (không bao giờ có header / key). */
export async function httpErrorSummary(res: Response): Promise<string> {
  const body = await res.text().catch(() => "");
  return `${res.status} ${body.replace(/\s+/g, " ").slice(0, 200)}`;
}
