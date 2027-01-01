// OGS-424 — People Studio V1 · Tab 8 "Working File" của trang Nhân sự (/hr/files): bảng kiểu FIN (OGS-396 / OGS-431) bỏ cột Brand, thêm
// quyền xem riêng cho file lương / hồ sơ nhân sự và chặn link trùng. THUẦN (máy chủ + trình duyệt + test: people-working-file-model.test.ts).
// Lớp DB: working-file-server.ts (loadPeopleWorkingFiles, lọc quyền); ghi: src/actions/working-files.ts (kiểm quyền từng file, chặn trùng) +
// people-working-files.ts (cột theo người). Bảng / lọc dùng lại fin-working-file-model.ts qua PEOPLE_FILE_LAYOUT.
//  - 6 cột mặc định đúng thứ tự: Name · URL · Type · Source · Status · Created date (không Brand, không Nhóm — Nhóm giữ trong DB, không hiện).
//  - Cột Type (id cố định 'wfc_hr_type', trùng prisma/sql/2027-01-01-ogs424-people-working-file-type.sql): Lương, Hồ sơ nhân sự, Hợp đồng
//    lao động, BHXH, Other.
//  - Type hiệu lực = Type đã lưu; Type trống → suy từ Nhóm cũ LÚC ĐỌC (không ghi DB): Lương → Lương, Hợp đồng lao động → Hợp đồng lao động,
//    BHXH → BHXH, còn lại → Other. Dùng cho badge, bộ lọc và kiểm quyền.
//  - Độ nhạy cảm theo Type hiệu lực (đọc từ JSON gốc theo id lựa chọn cố định — CEO đổi tên / bỏ lựa chọn cũng không mở khoá): Lương = lương
//    (chỉ người có quyền xem lương — canAccessSalary; bot / MCP / API luôn không); Hồ sơ nhân sự, Hợp đồng lao động, BHXH = hồ sơ (người qua
//    cổng vào tab); Other / lựa chọn tự thêm = thường.
//  - Link trùng (cùng ID file Google Drive / Docs hoặc cùng URL đã chuẩn hoá, chỉ trong Working File People, mọi trạng thái): chặn ở máy chủ,
//    chỉ báo "Link này đã có" (không lộ tên file người đó không xem được).

import { hasOptions, type WorkingLinkColumn, type WorkingLinkOption } from "@/lib/crm/customer-working-link-column-model";
import { isHttpUrl, normalizeWorkingLinkUrl, type WorkingLinkCell } from "@/lib/crm/customer-working-link-model";
import type { StudioFileLayout } from "@/lib/working-files/fin-working-file-model";

// ---------- Cột Type ----------

export const PEOPLE_TYPE_COLUMN_ID = "wfc_hr_type";
export const PEOPLE_GROUP_COLUMN_ID = "wfc_hr_group";

export const PEOPLE_TYPE_SLUGS = ["payroll", "profile", "labor_contract", "insurance", "other"] as const;
export type PeopleTypeSlug = (typeof PEOPLE_TYPE_SLUGS)[number];
export const peopleTypeOptionId = (slug: PeopleTypeSlug): string => `wfo_hr_type_${slug}`;
export const PEOPLE_TYPE_PAYROLL_ID = peopleTypeOptionId("payroll");
export const PEOPLE_TYPE_OTHER_ID = peopleTypeOptionId("other");

// i18n-ignore — tên lựa chọn là dữ liệu lưu DB (CEO đổi tên được ở Sửa cột), giữ đúng chữ spec.
const PEOPLE_TYPE_NAMES: Readonly<Record<PeopleTypeSlug, { name: string; color: WorkingLinkOption["color"]; tone: string }>> = {
  payroll: { name: "Lương", color: "green", tone: "type-bank" }, // i18n-ignore
  profile: { name: "Hồ sơ nhân sự", color: "purple", tone: "type-sop" }, // i18n-ignore
  labor_contract: { name: "Hợp đồng lao động", color: "default", tone: "type-contract" }, // i18n-ignore
  insurance: { name: "BHXH", color: "blue", tone: "type-planning" }, // i18n-ignore
  other: { name: "Other", color: "gray", tone: "" },
};

/** Cột Type mặc định của khu Nhân sự (vị trí 2 — ngay sau URL; thứ tự hiện theo PEOPLE_DEFAULT_COLUMN_IDS). */
export function peopleTypeColumn(): WorkingLinkColumn {
  return {
    id: PEOPLE_TYPE_COLUMN_ID,
    key: "type",
    name: "Type",
    type: "SELECT",
    position: 2,
    hidden: false,
    options: PEOPLE_TYPE_SLUGS.map((slug) => ({ id: peopleTypeOptionId(slug), name: PEOPLE_TYPE_NAMES[slug].name, color: PEOPLE_TYPE_NAMES[slug].color })),
  };
}

/** Lớp màu badge của 1 lựa chọn Type (dùng lại màu badge của FIN; Other / lựa chọn tự thêm → xám chung). */
export function peopleTypeTone(optionId: string): string {
  const slug = PEOPLE_TYPE_SLUGS.find((s) => peopleTypeOptionId(s) === optionId);
  return slug ? PEOPLE_TYPE_NAMES[slug].tone : "";
}

/** Nhóm cũ (id lựa chọn cố định của cột Nhóm — OGS-302) → Type. Nhóm trống / lựa chọn tự thêm → Other. */
export const PEOPLE_TYPE_BY_GROUP: Readonly<Record<string, string>> = {
  wfo_hr_grp_payroll: PEOPLE_TYPE_PAYROLL_ID,
  wfo_hr_grp_labor_contract: peopleTypeOptionId("labor_contract"),
  wfo_hr_grp_insurance: peopleTypeOptionId("insurance"),
};

export const peopleTypeOfGroup = (groupOptionId: unknown): string =>
  (typeof groupOptionId === "string" && PEOPLE_TYPE_BY_GROUP[groupOptionId]) || PEOPLE_TYPE_OTHER_ID;

// ---------- Bố cục bảng ----------

export const PEOPLE_SOURCE_COLUMN_ID = "wfc_hr_source";

/** 6 cột mặc định đúng thứ tự spec OGS-424 (id cố định của khu Nhân sự). */
export const PEOPLE_DEFAULT_COLUMN_IDS: readonly string[] = ["wfc_hr_name", "wfc_hr_url", PEOPLE_TYPE_COLUMN_ID, PEOPLE_SOURCE_COLUMN_ID, "wfc_hr_status", "wfc_hr_created"];

export const PEOPLE_FILE_LAYOUT: StudioFileLayout = {
  defaultColumnIds: PEOPLE_DEFAULT_COLUMN_IDS,
  sourceColumnId: PEOPLE_SOURCE_COLUMN_ID,
  internalOptionId: "wfo_hr_src_internal",
};

// ---------- Type hiệu lực + độ nhạy cảm ----------

const asValues = (raw: unknown): Record<string, unknown> =>
  typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};

/** Id Type ĐÃ LƯU của 1 dòng (JSON gốc; chọn 1 → 1 id, dữ liệu dạng mảng → các id chuỗi). */
function storedTypeIds(values: Record<string, unknown>): string[] {
  const v = values[PEOPLE_TYPE_COLUMN_ID];
  if (typeof v === "string") return v !== "" ? [v] : [];
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === "string" && x !== "");
  return [];
}

/** Type hiệu lực (id lựa chọn): Type đã lưu; trống → suy từ Nhóm (không ghi DB). */
export function peopleEffectiveTypeIds(rawValues: unknown): string[] {
  const values = asValues(rawValues);
  const stored = storedTypeIds(values);
  return stored.length > 0 ? stored : [peopleTypeOfGroup(values[PEOPLE_GROUP_COLUMN_ID])];
}

export type PeopleFileSensitivity = "salary" | "profile" | "normal";

const SENSITIVITY_BY_TYPE: Readonly<Record<string, PeopleFileSensitivity>> = {
  [PEOPLE_TYPE_PAYROLL_ID]: "salary",
  [peopleTypeOptionId("profile")]: "profile",
  [peopleTypeOptionId("labor_contract")]: "profile",
  [peopleTypeOptionId("insurance")]: "profile",
};

const RANK: Readonly<Record<PeopleFileSensitivity, number>> = { normal: 0, profile: 1, salary: 2 };

/** Độ nhạy cảm của 1 dòng theo Type hiệu lực (nhiều Type → mức cao nhất). */
export function peopleFileSensitivity(rawValues: unknown): PeopleFileSensitivity {
  let out: PeopleFileSensitivity = "normal";
  for (const id of peopleEffectiveTypeIds(rawValues)) {
    const s = SENSITIVITY_BY_TYPE[id] ?? "normal";
    if (RANK[s] > RANK[out]) out = s;
  }
  return out;
}

/** Quyền xem riêng của người gọi (đã qua cổng vào tab). `canSalary` = canAccessSalary (bot / MCP / API luôn false). */
export interface PeopleFileAccess {
  canSalary: boolean;
}

/** Người gọi (đã qua cổng vào tab) xem / tìm / sửa / xoá được dòng này không. */
export const canSeePeopleFile = (rawValues: unknown, access: PeopleFileAccess): boolean => peopleFileSensitivity(rawValues) !== "salary" || access.canSalary;

/** Lọc bỏ dòng người gọi không được xem (chạy ở máy chủ TRƯỚC khi gửi ra trình duyệt / API). */
export const visiblePeopleFiles = <T extends { values: unknown }>(files: readonly T[], access: PeopleFileAccess): T[] =>
  files.filter((f) => canSeePeopleFile(f.values, access));

/**
 * Ô Type để hiện / lọc: dòng chưa lưu Type → điền Type suy từ Nhóm (chỉ trong dữ liệu gửi ra, không ghi DB). Lựa chọn suy ra không còn
 * trong cột (CEO đã bỏ) → để trống.
 */
export function withEffectiveTypeCell(
  cells: Record<string, WorkingLinkCell>,
  rawValues: unknown,
  typeColumn: Pick<WorkingLinkColumn, "id" | "type" | "options"> | null,
): Record<string, WorkingLinkCell> {
  if (!typeColumn || !hasOptions(typeColumn.type)) return cells;
  const current = cells[typeColumn.id];
  if (current !== undefined && current !== null && !(Array.isArray(current) && current.length === 0)) return cells;
  if (storedTypeIds(asValues(rawValues)).length > 0) return cells;
  const ids = peopleEffectiveTypeIds(rawValues).filter((id) => typeColumn.options.some((o) => o.id === id));
  if (ids.length === 0) return cells;
  return { ...cells, [typeColumn.id]: typeColumn.type === "MULTI_SELECT" ? ids : ids[0] };
}

// ---------- Chặn link trùng ----------

const GOOGLE_ID = /^[A-Za-z0-9_-]{10,}$/;

/** ID file / thư mục Google Drive (Drive, Docs, Sheets, Slides, Forms) trong URL; không phải link Google → null. */
export function googleFileId(url: string): string | null {
  const s = url.trim();
  if (!isHttpUrl(s)) return null;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  if (host !== "drive.google.com" && host !== "docs.google.com") return null;
  const byPath = /\/(?:d|folders)\/([A-Za-z0-9_-]{10,})/.exec(u.pathname);
  if (byPath) return byPath[1];
  const byQuery = u.searchParams.get("id");
  return byQuery && GOOGLE_ID.test(byQuery) ? byQuery : null;
}

/** Khoá so trùng của 1 URL: URL đã chuẩn hoá + ID file Google (nếu có). */
export function peopleLinkKeys(url: string): string[] {
  const keys = [`url:${normalizeWorkingLinkUrl(url)}`];
  const id = googleFileId(url);
  if (id) keys.push(`gid:${id}`);
  return keys;
}

/** 2 URL là cùng 1 link (cùng URL chuẩn hoá hoặc cùng ID file Google). */
export function isSamePeopleLink(a: string, b: string): boolean {
  const ka = peopleLinkKeys(a);
  return peopleLinkKeys(b).some((k) => ka.includes(k));
}

/** Dòng khác (mọi trạng thái, MỌI độ nhạy cảm) trùng link — id dòng đầu tiên; không trùng → null. */
export function findPeopleDuplicate(url: string, files: readonly { id: string; url: string }[], exceptId: string | null): string | null {
  if (!url.trim()) return null;
  return files.find((f) => f.id !== exceptId && isSamePeopleLink(url, f.url))?.id ?? null;
}

/** Tên các dòng người xem đang thấy trùng link (cảnh báo ngay trong form — máy chủ vẫn chặn khi lưu). */
export function peopleDuplicateNames(url: string, rows: readonly { id: string; name: string; url: string }[], exceptId: string | null): string[] {
  const s = url.trim();
  if (!s || !isHttpUrl(s)) return [];
  return rows.filter((r) => r.id !== exceptId && isSamePeopleLink(s, r.url)).map((r) => r.name);
}
