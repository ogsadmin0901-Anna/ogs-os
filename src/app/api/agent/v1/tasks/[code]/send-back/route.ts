import { agentRoute, readJson } from "@/lib/agent/api";
import { sendBackFromComment } from "@/lib/agent/send-back";

// POST /api/agent/v1/tasks/KEY-12/send-back { commentId } — Agent PO trả Dev sửa tiếp theo bình luận thường của NGƯỜI ở "Chờ duyệt code" /
// "Xong" (kể cả việc người đã đóng tay), hoặc agent kiểm thấy người yêu cầu sửa ở bước kiểm (ai:cho-review / ai:cho-uiux / ai:cho-kiem-thu /
// ai:cho-buoc-agent) — như nút Góp ý / Yêu cầu sửa tiếp, cùng luật ai bấm được (lib/agent/send-back.ts). 200:
// { code, sent: true, from, to: "ai:dang-code", status, reopened, author } | { code, sent: false, reason: "not-approver", author, approvers }
// (người viết không bấm được nút — không đổi gì; bot @nhắc `approvers`). 409: việc không ở các bước đó / bình luận cũ hơn lúc vào bước
// (chỉ Chờ duyệt code / Xong); việc đã Xong (trạng thái DONE — OGS-314: agent không mở lại việc Xong, không đổi gì; PO trả lời trên việc, nhờ
// người bấm "Yêu cầu sửa tiếp" hoặc bỏ tick);
// 400: bình luận không có / của bot / của tài khoản đã khoá / câu nút bấm. 403: bot gọi không phải Agent PO (Chờ duyệt code / Xong) hoặc
// không phải bot làm bước kiểm đó (đúng vai + đúng bot được giao).
export const POST = agentRoute<{ code: string }>(async ({ session, request, params, canPlan }) =>
  sendBackFromComment(session, params.code, await readJson(request), { canPlan }),
);
