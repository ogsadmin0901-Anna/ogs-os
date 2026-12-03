// "Luật gốc" của bot trợ lý dạng chữ cho anh Thắng XEM (app Trợ lý OS → tab Training → "Xem luật gốc"): tính cách + luật trả lời tin
// nhắn + luật viết bản tin — đúng những gì AI nhận (prompts.ts), theo công tắc hiện tại. Runner ghi ra ~/.config/tro-ly/luat-goc.md;
// build app đóng kèm 1 bản (scripts/tro-ly/print-rules.ts). THUẦN — có test.

import { BRIEF_RULES, PERSONA, replySystemPrompt, type AssistantSettings } from "./prompts";

export function buildRulesDoc(settings: AssistantSettings): string {
  const replyRules = replySystemPrompt(undefined, settings).slice(PERSONA.length).trim();
  return [
    "# Luật gốc của Trợ lý",
    "",
    "> File này chỉ để xem: đây là những gì Trợ lý đang làm theo (đúng với code đang chạy). Sửa ở đây không có tác dụng.",
    "> Muốn dạy thêm: app Trợ lý OS → tab Training → Hướng dẫn thêm. Muốn đổi luật gốc: nhờ dev sửa src/lib/agent/assistant/prompts.ts.",
    "",
    `Công tắc tán gẫu: ${settings.chitchat ? "BẬT" : "TẮT"}`,
    "",
    "## Tính cách",
    "",
    PERSONA,
    "",
    "## Khi trả lời tin nhắn",
    "",
    replyRules,
    "",
    "## Khi viết bản tin sáng",
    "",
    BRIEF_RULES,
    "",
  ].join("\n");
}
