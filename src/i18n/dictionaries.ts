// Mọi bộ chữ VI / EN của app (OGS-234): từ điển chính messages/*.json + các bộ từ điển riêng còn nằm ngoài (CEO mục tiêu kinh doanh,
// Chat, Commerce, Company Hub, Hệ thống, Doanh thu / Chi phí / Lợi nhuận, Loại nhân sự, Nhập khách, Nhập dự án). Test vi-purity /
// en-completeness quét hết các bộ này — thêm bộ từ điển riêng mới thì thêm vào đây.
// Chỉ dùng ở test / script (nạp cả file chữ chung) — KHÔNG import ở component.

import appVi from "../../messages/vi.json";
import appEn from "../../messages/en.json";
import chatVi from "../lib/chat/messages/vi.json";
import chatEn from "../lib/chat/messages/en.json";
import commerceVi from "../lib/commerce/messages/vi.json";
import commerceEn from "../lib/commerce/messages/en.json";
import hubVi from "../lib/company-hub/messages/vi.json";
import hubEn from "../lib/company-hub/messages/en.json";
import { BIZ_MESSAGES } from "../lib/ceo/goal-business-i18n";
import { DATA_HUB_MESSAGES } from "../lib/data-hub/data-hub-i18n";
import { finMessages } from "../lib/finance/pnl-i18n";
import { EMPLOYEE_TYPE_NAMES } from "../lib/hr/hr-i18n";
import { CI_MESSAGES } from "../lib/import/customer-import-i18n";
import { PI_MESSAGES } from "../lib/import/project-import-i18n";
import type { MessageTree } from "./vi-purity";

export type { MessageTree };

export interface Dictionary {
  /** Tên bộ (dùng làm tiền tố khoá khi báo lỗi, vd "ceoGoals:tabs.clients"). */
  name: string;
  /** File chứa bộ chữ. */
  file: string;
  vi: MessageTree;
  en: MessageTree;
}

const tree = (v: unknown): MessageTree => v as MessageTree;

export const DICTIONARIES: readonly Dictionary[] = [
  { name: "app", file: "messages/{vi,en}.json", vi: tree(appVi), en: tree(appEn) },
  { name: "ceoGoals", file: "src/lib/ceo/goal-business-i18n.ts", vi: tree(BIZ_MESSAGES.vi), en: tree(BIZ_MESSAGES.en) },
  { name: "chat", file: "src/lib/chat/messages/{vi,en}.json", vi: tree(chatVi), en: tree(chatEn) },
  { name: "commerce", file: "src/lib/commerce/messages/{vi,en}.json", vi: tree(commerceVi), en: tree(commerceEn) },
  { name: "companyHub", file: "src/lib/company-hub/messages/{vi,en}.json", vi: tree(hubVi), en: tree(hubEn) },
  { name: "dataHub", file: "src/lib/data-hub/data-hub-i18n.ts", vi: tree(DATA_HUB_MESSAGES.vi), en: tree(DATA_HUB_MESSAGES.en) },
  { name: "financePnl", file: "src/lib/finance/pnl-i18n.ts", vi: tree(finMessages("vi")), en: tree(finMessages("en")) },
  { name: "hrEmployeeType", file: "src/lib/hr/hr-i18n.ts", vi: tree(EMPLOYEE_TYPE_NAMES.vi), en: tree(EMPLOYEE_TYPE_NAMES.en) },
  { name: "customerImport", file: "src/lib/import/customer-import-i18n.ts", vi: tree(CI_MESSAGES.vi), en: tree(CI_MESSAGES.en) },
  { name: "projectImport", file: "src/lib/import/project-import-i18n.ts", vi: tree(PI_MESSAGES.vi), en: tree(PI_MESSAGES.en) },
];

/** Khoá lá (chuỗi) → giá trị. Khoá có dấu "." trong tên (bộ Hệ thống / Nhập khách dùng khoá phẳng "page.title") vẫn nối bằng ".". */
export function leaves(t: MessageTree, prefix = "", out = new Map<string, string>()): Map<string, string> {
  for (const [k, v] of Object.entries(t)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out.set(key, v);
    else leaves(v, key, out);
  }
  return out;
}

/** Khoá đầy đủ để báo lỗi / tra ngoại lệ: bộ chính giữ nguyên khoá ("components.x.y"), bộ riêng thêm tên bộ ("ceoGoals.tabs.clients"). */
export function dictKey(dict: Dictionary, key: string): string {
  return dict.name === "app" ? key : `${dict.name}:${key}`;
}
