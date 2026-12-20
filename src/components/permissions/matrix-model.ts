import type { Translate } from "@/i18n/translate";
// Mô hình ma trận vai trò × quyền dùng chung cho trang Roles (toàn app) và Cài đặt space → Vai trò & phân quyền
// (docs/permissions-ui/DESIGN.md). Module thuần: dựng dòng (gộp cặp "của mình" / "của người khác" thành 1 dòng 3 mức),
// tính quyền hiệu lực (quyền luôn bật + quyền ngầm), bật / tắt ô, cả nhóm, đếm thay đổi chưa lưu, tóm tắt vai trò.
// Không đổi semantics: danh sách quyền trả ra là đúng tập key sẽ gửi cho server (server vẫn chuẩn hoá lại).

/** Một quyền trong catalog (đã lọc theo màn). */
export interface MatrixPermissionDef {
  key: string;
  label: string;
  hint?: string;
}

/** Dòng ma trận: 1 quyền (ô tick) hoặc 1 cặp của mình / người khác (bộ chọn Không · Của mình · Tất cả). */
export type MatrixRow =
  | { kind: "single"; id: string; key: string; label: string; hint?: string }
  | { kind: "pair"; id: string; ownKey: string; othersKey: string; label: string; hint?: string };

export interface MatrixGroup {
  key: string;
  label: string;
  /** Nhãn ngắn cho thẻ tóm tắt (vd "CRM" thay "Khách hàng (CRM)"). */
  shortLabel?: string;
  rows: MatrixRow[];
}

/** Luật quyền của màn: quyền luôn bật với mọi vai trò + quyền ngầm (có key vế phải → coi như có key). */
export interface MatrixRules {
  alwaysOn: readonly string[];
  /** Các key kéo theo `key` (rỗng nếu không phải quyền ngầm). */
  impliedBy: (key: string) => readonly string[];
  labelOf: (key: string) => string;
}

export type PairLevel = "none" | "own" | "all";

export const PAIR_LEVELS = (tr: Translate): readonly { value: PairLevel; label: string; title: string }[] => ([
  { value: "none", label: tr("khong"), title: tr("khongCoQuyen") },
  { value: "own", label: tr("cuaMinh"), title: tr("chiVoiDoCuaMinh") },
  { value: "all", label: tr("tatCa"), title: tr("cuaMinhVaCuaNguoi") },
]);

// Hậu tố cặp quyền: bản VI "… của mình" / "… của người khác", bản EN "… (own…)" / "… (others')".
const OWN_SUFFIX = /\s*(?:của mình\b|\(own\b).*$/iu;
const OTHERS_SUFFIX = /\s*(?:của người khác\b|\(others'?\)).*$/iu;

/** "Sửa việc của mình" → "Sửa việc"; "Sửa goal của mình (mình là PIC…)" → "Sửa goal". */
export function pairLabel(own: MatrixPermissionDef, others: MatrixPermissionDef): string {
  const fromOwn = own.label.replace(OWN_SUFFIX, "").trim();
  if (fromOwn && fromOwn !== own.label) return fromOwn;
  const fromOthers = others.label.replace(OTHERS_SUFFIX, "").trim();
  return fromOthers || others.label;
}

function pairHint(tr: Translate, own: MatrixPermissionDef, others: MatrixPermissionDef): string {
  return tr("cuaMinhTatCa", { value: own.hint ?? own.label, value2: others.hint ?? others.label });
}

/**
 * Dòng ma trận theo thứ tự catalog. `ownOf` = key "người khác" → key "của mình". Cặp chỉ gộp khi cả 2 key cùng có mặt
 * (thiếu 1 vế → hiện như quyền đơn); dòng cặp đứng ở vị trí của vế xuất hiện trước.
 */
export function buildRows(tr: Translate, defs: readonly MatrixPermissionDef[], ownOf: (othersKey: string) => string | undefined): MatrixRow[] {
  const byKey = new Map(defs.map((def) => [def.key, def]));
  const ownByOthers = new Map<string, string>();
  const othersByOwn = new Map<string, string>();
  for (const def of defs) {
    const own = ownOf(def.key);
    if (!own || own === def.key || !byKey.has(own)) continue;
    ownByOthers.set(def.key, own);
    othersByOwn.set(own, def.key);
  }
  const used = new Set<string>();
  const rows: MatrixRow[] = [];
  for (const def of defs) {
    if (used.has(def.key)) continue;
    const othersKey = ownByOthers.has(def.key) ? def.key : othersByOwn.get(def.key);
    const ownKey = othersKey ? ownByOthers.get(othersKey) : undefined;
    const own = ownKey ? byKey.get(ownKey) : undefined;
    const others = othersKey ? byKey.get(othersKey) : undefined;
    if (ownKey && othersKey && own && others) {
      used.add(ownKey).add(othersKey);
      rows.push({ kind: "pair", id: othersKey, ownKey, othersKey, label: pairLabel(own, others), hint: pairHint(tr, own, others) });
      continue;
    }
    used.add(def.key);
    rows.push({ kind: "single", id: def.key, key: def.key, label: def.label, hint: def.hint });
  }
  return rows;
}

/** Mọi key của 1 dòng. */
export function rowKeys(row: MatrixRow): string[] {
  return row.kind === "pair" ? [row.ownKey, row.othersKey] : [row.key];
}

/** Quyền hiệu lực: đã lưu / nháp + quyền luôn bật + quyền ngầm (lặp tới khi ổn định). Trả Set mới. */
export function effectivePermissions(current: readonly string[], rules: MatrixRules, candidates: readonly string[]): Set<string> {
  const set = new Set<string>([...current, ...rules.alwaysOn]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const key of candidates) {
      if (!set.has(key) && rules.impliedBy(key).some((source) => set.has(source))) {
        set.add(key);
        grew = true;
      }
    }
  }
  return set;
}

export function pairLevel(effective: ReadonlySet<string>, row: Extract<MatrixRow, { kind: "pair" }>): PairLevel {
  if (effective.has(row.othersKey)) return "all";
  return effective.has(row.ownKey) ? "own" : "none";
}

/**
 * Đặt mức của 1 cặp. "Tất cả" lưu cả 2 key (giữ nguyên nếu đã ở mức Tất cả — không tạo nháp thừa), "Của mình" chỉ key
 * của mình, "Không" bỏ cả 2. Trả mảng mới.
 */
export function setPairLevel(current: readonly string[], row: Extract<MatrixRow, { kind: "pair" }>, level: PairLevel): string[] {
  const next = new Set(current);
  if (level === "all") {
    if (next.has(row.othersKey)) return [...current];
    next.add(row.othersKey).add(row.ownKey);
  } else if (level === "own") {
    next.delete(row.othersKey);
    next.add(row.ownKey);
  } else {
    next.delete(row.othersKey);
    next.delete(row.ownKey);
  }
  return [...next];
}

/** Bật / tắt 1 quyền đơn; quyền luôn bật không bỏ được. Trả mảng mới. */
export function toggleSingle(current: readonly string[], key: string, on: boolean, alwaysOn: readonly string[]): string[] {
  const next = new Set(current);
  if (on) next.add(key);
  else if (!alwaysOn.includes(key)) next.delete(key);
  return [...next];
}

/** Dòng bị khoá theo người xem (vd ô lương chỉ CEO sửa — OGS-168): dòng đơn có key trong danh sách, dòng cặp có 1 trong 2 key. */
export function rowLocked(row: MatrixRow, lockedKeys?: ReadonlySet<string>): boolean {
  if (!lockedKeys || lockedKeys.size === 0) return false;
  return row.kind === "pair" ? lockedKeys.has(row.ownKey) || lockedKeys.has(row.othersKey) : lockedKeys.has(row.key);
}

/**
 * Bật (mức cao nhất) / tắt mọi dòng của 1 nhóm cho 1 vai trò; quyền ngoài nhóm và dòng bị khoá (lockedKeys) giữ nguyên.
 * Trả mảng mới.
 */
export function setGroup(
  current: readonly string[],
  group: MatrixGroup,
  on: boolean,
  alwaysOn: readonly string[],
  lockedKeys?: ReadonlySet<string>,
): string[] {
  let next: string[] = [...current];
  for (const row of group.rows) {
    if (rowLocked(row, lockedKeys)) continue;
    if (row.kind === "pair") {
      next = setPairLevel(next, row, on ? "all" : "none");
      continue;
    }
    next = toggleSingle(next, row.key, on, alwaysOn);
  }
  return next;
}

/** Dòng có quyền ở mức nào đó (đơn: hiệu lực; cặp: khác "Không"). */
export function rowGranted(effective: ReadonlySet<string>, row: MatrixRow): boolean {
  return row.kind === "pair" ? pairLevel(effective, row) !== "none" : effective.has(row.key);
}

/** Dòng đã ở mức cao nhất. */
function rowFull(effective: ReadonlySet<string>, row: MatrixRow): boolean {
  return row.kind === "pair" ? pairLevel(effective, row) === "all" : effective.has(row.key);
}

export interface GroupTally {
  granted: number;
  total: number;
  /** Mọi dòng đã ở mức cao nhất → nút nhóm là "Tắt hết". */
  full: boolean;
  /** Nhóm có dòng sửa được (không phải toàn quyền luôn bật). */
  editable: boolean;
}

export function groupTally(
  effective: ReadonlySet<string>,
  group: MatrixGroup,
  alwaysOn: readonly string[],
  lockedKeys?: ReadonlySet<string>,
): GroupTally {
  const editableRows = group.rows.filter((row) => !rowLocked(row, lockedKeys) && (row.kind === "pair" || !alwaysOn.includes(row.key)));
  return {
    granted: group.rows.filter((row) => rowGranted(effective, row)).length,
    total: group.rows.length,
    full: editableRows.every((row) => rowFull(effective, row)),
    editable: editableRows.length > 0,
  };
}

/** Giá trị hiển thị của 1 ô (so sánh giữa các vai trò). */
export function cellValue(effective: ReadonlySet<string>, row: MatrixRow): string {
  return row.kind === "pair" ? pairLevel(effective, row) : effective.has(row.key) ? "on" : "off";
}

/** Ô đổi so với bản đã lưu (theo key người dùng tick — ô tự có do quyền khác không tính). */
export function cellChanged(current: ReadonlySet<string>, saved: ReadonlySet<string>, row: MatrixRow): boolean {
  if (row.kind === "single") return current.has(row.key) !== saved.has(row.key);
  return storedLevel(current, row) !== storedLevel(saved, row);
}

function storedLevel(set: ReadonlySet<string>, row: Extract<MatrixRow, { kind: "pair" }>): PairLevel {
  if (set.has(row.othersKey)) return "all";
  return set.has(row.ownKey) ? "own" : "none";
}

/** Số ô đã đổi của 1 vai trò. */
export function changedCellCount(groups: readonly MatrixGroup[], current: readonly string[], saved: readonly string[]): number {
  const cur = new Set(current);
  const old = new Set(saved);
  let count = 0;
  for (const group of groups) for (const row of group.rows) if (cellChanged(cur, old, row)) count++;
  return count;
}

/** Mọi key của các nhóm (để tính quyền ngầm). */
export function allRowKeys(groups: readonly MatrixGroup[]): string[] {
  return groups.flatMap((group) => group.rows.flatMap(rowKeys));
}

/** Tìm không phân biệt hoa thường / dấu tiếng Việt ("xoa" khớp "Xoá"). */
export function normalizeSearch(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/đ/gi, "d").toLowerCase().trim();
}

export function rowMatches(row: MatrixRow, query: string): boolean {
  if (!query) return true;
  return normalizeSearch(`${row.label} ${row.hint ?? ""}`).includes(query);
}

// ---------- Tóm tắt vai trò ----------

export interface SummaryHighlight {
  key: string;
  on: string;
  off?: string;
}

export interface RoleSummary {
  phrases: string[];
  groups: { key: string; label: string; granted: number; total: number }[];
  granted: number;
  total: number;
}

type Aggregate = PairLevel | "mixed" | null;

function aggregate(levels: PairLevel[]): Aggregate {
  if (levels.length === 0) return null;
  return levels.every((level) => level === levels[0]) ? levels[0] : "mixed";
}

/** "Sửa / xoá" + mức → câu ngắn. `noun` (vd "goal") thay cho "thứ" / "đồ" chung chung. */
function levelPhrase(tr: Translate, verb: string, level: Exclude<Aggregate, null>, noun?: string): string {
  if (level === "all") return tr("moi", { verb, value: noun ?? tr("thu") });
  if (level === "own") return tr("cuaMinhB", { verb, value: noun ?? tr("do") });
  if (level === "none") return tr("khongB", { value: verb.toLowerCase(), value2: noun ? ` ${noun}` : "" });
  return tr("tuyMuc", { verb, value: noun ? `${noun} ` : "" });
}

export interface SummaryOptions {
  /** Quyền then chốt của màn (vd "space.manage"). */
  highlights: readonly SummaryHighlight[];
  /** Vai trò toàn quyền (Owner / Admin). */
  locked: boolean;
  /** Danh từ cho câu sửa / xoá, vd "goal" → "Sửa / xoá goal của mình". */
  noun?: string;
  /** Câu thêm của màn, vd "Thấy 7/12 menu". */
  extra?: (effective: ReadonlySet<string>) => string[];
}

const isDeleteRow = (row: Extract<MatrixRow, { kind: "pair" }>) => /\.delete/.test(row.othersKey);
const isViewKey = (key: string) => /\.view$/.test(key);

/**
 * Câu tóm tắt cho thẻ vai trò, vd "Sửa / xoá đồ của mình · Không quản trị space". `highlights` = quyền then chốt của màn
 * (vd "space.manage"). Vai trò chỉ có quyền xem → "Chỉ xem".
 */
export function summarizeRole(tr: Translate, effective: ReadonlySet<string>, groups: readonly MatrixGroup[], options: SummaryOptions): RoleSummary {
  const { highlights, locked, noun, extra } = options;
  const tallies = groups.map((group) => ({
    key: group.key,
    label: group.shortLabel ?? group.label,
    granted: group.rows.filter((row) => rowGranted(effective, row)).length,
    total: group.rows.length,
  }));
  const granted = tallies.reduce((sum, t) => sum + t.granted, 0);
  const total = tallies.reduce((sum, t) => sum + t.total, 0);
  if (locked) return { phrases: [tr("toanQuyenKhongChinh")], groups: tallies, granted: total, total };
  const extraPhrases = extra?.(effective) ?? [];

  const rows = groups.flatMap((group) => group.rows);
  const singles = rows.filter((row): row is Extract<MatrixRow, { kind: "single" }> => row.kind === "single");
  const onlyView = rows.every(
    (row) => !rowGranted(effective, row) || (row.kind === "single" && isViewKey(row.key)),
  );
  if (onlyView && singles.some((row) => effective.has(row.key))) {
    return { phrases: [tr("chiXem"), ...extraPhrases], groups: tallies, granted, total };
  }

  const pairs = rows.filter((row): row is Extract<MatrixRow, { kind: "pair" }> => row.kind === "pair");
  const edit = aggregate(pairs.filter((row) => !isDeleteRow(row)).map((row) => pairLevel(effective, row)));
  const del = aggregate(pairs.filter(isDeleteRow).map((row) => pairLevel(effective, row)));
  const phrases: string[] = [];
  if (edit && del && edit === del) phrases.push(levelPhrase(tr, tr("suaXoa"), edit, noun));
  else {
    if (edit) phrases.push(levelPhrase(tr, tr("sua"), edit, noun));
    if (del) phrases.push(levelPhrase(tr, tr("xoa"), del, noun));
  }
  for (const h of highlights) {
    if (effective.has(h.key)) phrases.push(h.on);
    else if (h.off) phrases.push(h.off);
  }
  return { phrases: [...phrases, ...extraPhrases], groups: tallies, granted, total };
}
