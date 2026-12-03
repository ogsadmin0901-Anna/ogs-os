import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRulesDoc } from "./rules-doc";

test("buildRulesDoc: đủ 3 phần tính cách / trả lời tin nhắn / bản tin, ghi rõ chỉ để xem", () => {
  const doc = buildRulesDoc({ chitchat: false });
  assert.match(doc, /^# Luật gốc của Trợ lý/);
  assert.match(doc, /chỉ để xem/);
  assert.match(doc, /## Tính cách[\s\S]*xưng "em"/);
  assert.match(doc, /## Khi trả lời tin nhắn[\s\S]*BẢO MẬT/);
  assert.match(doc, /## Khi viết bản tin sáng[\s\S]*Cần xử lý/);
});

test("buildRulesDoc: phản ánh công tắc tán gẫu đang bật / tắt", () => {
  assert.match(buildRulesDoc({ chitchat: false }), /Công tắc tán gẫu: TẮT/);
  assert.match(buildRulesDoc({ chitchat: false }), /gợi ý em giúp được gì/);
  assert.match(buildRulesDoc({ chitchat: true }), /Công tắc tán gẫu: BẬT/);
  assert.match(buildRulesDoc({ chitchat: true }), /trò chuyện thoải mái/);
});
