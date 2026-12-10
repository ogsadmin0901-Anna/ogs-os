// Hàm dịch cho test node:test (OGS-73): hàm / hằng đã nhận tham số t vẫn test được bằng bản VI thật trong messages/vi.json.
import { createTranslator } from "next-intl";
import vi from "../../messages/vi.json";
import type { Translate } from "./translate";

/** t của 1 namespace theo bản VI (test giữ nguyên câu tiếng Việt như trước). */
export function testTranslator(namespace: string): Translate {
  const t = createTranslator({ locale: "vi", messages: vi, namespace: namespace as never, timeZone: "Asia/Ho_Chi_Minh" });
  return (key, values) => (t as unknown as Translate)(key, values);
}
