import { NextResponse, type NextRequest } from "next/server";
import { runAsAgent } from "@/lib/agent/context";
import { verifyAgentToken } from "@/lib/agent/token";
import { AVATAR_UPLOAD_SPEC } from "@/lib/avatar-upload";
import { handleUpload } from "@/lib/upload-route";

// POST /api/agent/v1/me/avatar — multipart { file: ảnh webp / jpg vuông ≤ 2MB (nên 512×512), userId: id của bot (GET /me) }: bot đổi
// ảnh đại diện của CHÍNH nó (vd anh Thắng chọn ảnh trong app Trợ lý OS → máy chạy bot tải lên). Cùng kiểm tra như /api/upload-avatar
// (dung lượng, magic bytes, rate limit, chỉ đổi ảnh của mình); trả { fileUrl, … } hoặc { error }.
export async function POST(request: NextRequest): Promise<NextResponse> {
  const verified = await verifyAgentToken(request.headers.get("authorization"));
  if (!verified) return NextResponse.json({ error: "Token không hợp lệ, đã thu hồi hoặc hết hạn" }, { status: 401 });
  return runAsAgent(verified.userId, () => handleUpload(request, AVATAR_UPLOAD_SPEC));
}
