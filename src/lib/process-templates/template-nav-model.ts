// OGS-433 — đường đi giữa màn "Áp mẫu việc" (/spaces/<id>/customers/apply-template) và màn sửa mẫu (/ceo/process-templates). THUẦN — dùng
// chung server / client / test template-nav-model.test.ts.
//  - Áp mẫu → nút "Sửa mẫu": mở màn sửa đúng mẫu đang chọn (?mau=ops | launch), kèm đường quay lại (?back=<địa chỉ màn Áp mẫu>).
//  - Màn sửa: chỉ nhận đường quay lại trong Ogs OS (isSafeInternalPath); nút "Quay lại Áp mẫu việc" về đường đó kèm ?mau=<mẫu đang xem>.
//  - Áp mẫu đọc ?mau=: chỉ nhận mẫu sửa được có trong danh sách mẫu của nguồn đang xem; lạ → mẫu đầu như cũ.

import { isSafeInternalPath } from "@/lib/back-nav-model";
import { EDITABLE_TEMPLATES, type EditableTemplateKey } from "@/lib/process-templates/template-edit-model";

export const PROCESS_TEMPLATES_PATH = "/ceo/process-templates";
/** Tham số trên URL màn sửa mẫu: đường quay lại. */
export const TEMPLATE_BACK_PARAM = "back";
/** Tham số chọn mẫu — dùng chung cho màn sửa mẫu và màn Áp mẫu việc. */
export const TEMPLATE_KEY_PARAM = "mau";

/** Đường quay lại nhận từ URL: chỉ đường dẫn trong Ogs OS (bắt đầu bằng 1 "/"); lạ / trỏ ra ngoài → null (không hiện nút quay lại). */
export function templateBackParam(value: unknown): string | null {
  const v = Array.isArray(value) ? value[0] : value;
  return isSafeInternalPath(v) ? v : null;
}

/** Địa chỉ màn sửa mẫu của 1 mẫu, kèm đường quay lại nếu hợp lệ. */
export function processTemplateEditHref(key: EditableTemplateKey, back?: string | null): string {
  const q = new URLSearchParams({ [TEMPLATE_KEY_PARAM]: key });
  const safe = templateBackParam(back);
  if (safe) q.set(TEMPLATE_BACK_PARAM, safe);
  return `${PROCESS_TEMPLATES_PATH}?${q.toString()}`;
}

/** Đường quay lại kèm mẫu đang xem ở màn sửa (?mau=<khoá>, thay giá trị cũ nếu có) — màn Áp mẫu chọn sẵn mẫu đó. */
export function backHrefWithTemplate(back: string, key: EditableTemplateKey): string {
  const hashAt = back.indexOf("#");
  const beforeHash = hashAt >= 0 ? back.slice(0, hashAt) : back;
  const hash = hashAt >= 0 ? back.slice(hashAt) : "";
  const qAt = beforeHash.indexOf("?");
  const path = qAt >= 0 ? beforeHash.slice(0, qAt) : beforeHash;
  const q = new URLSearchParams(qAt >= 0 ? beforeHash.slice(qAt + 1) : "");
  q.set(TEMPLATE_KEY_PARAM, key);
  return `${path}?${q.toString()}${hash}`;
}

/**
 * Mẫu chọn sẵn ở màn Áp mẫu từ ?mau=<khoá>: chỉ nhận khoá của mẫu sửa được VÀ có trong danh sách mẫu của nguồn đang xem; lạ → null
 * (màn Áp mẫu giữ như cũ — chọn mẫu đầu danh sách).
 */
export function preselectedTemplate<T extends { name: string }>(templates: readonly T[], key: unknown): T | null {
  const k = Array.isArray(key) ? key[0] : key;
  const editable = EDITABLE_TEMPLATES.find((t) => t.key === k);
  if (!editable) return null;
  return templates.find((t) => t.name === editable.name) ?? null;
}
