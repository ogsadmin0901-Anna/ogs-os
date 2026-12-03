// Ô Dự án + Chỉ tiêu phục vụ trong khung chi tiết Epic / Story / Task (EXC-1791) — luật thuần, dùng cả client lẫn server / test.
// Story / Task không có cột dự án riêng: dự án = dự án của Epic cha; ô Dự án chỉ để lọc ô Epic (spec mục 12, G1).
// Không import @/lib/epic-type (module đó import db) → dùng chuỗi "Epic" như lib/intake.ts.

export const NO_PROJECT_LABEL = "Không thuộc dự án";
export const PICK_PROJECT_FIRST = "Chọn dự án trước";
export const PICK_EPIC_FIRST = "Chọn Epic của dự án để gắn chỉ tiêu";
export const PROJECT_HAS_NO_TARGETS = "Dự án này chưa có chỉ tiêu";
/** Việc thuộc dự án Riêng tư người xem không thấy (EXC-1788) — không lộ tên dự án. */
export const PRIVATE_PROJECT_LABEL = "Dự án riêng tư";

/** Loại việc có ô Dự án / Chỉ tiêu: Epic, hoặc Story / Task. Bug, Deal, việc con → null (spec G4). */
export type ProjectFieldKind = "epic" | "story";

export function projectFieldKind(typeName: string | null | undefined): ProjectFieldKind | null {
  const name = (typeName ?? "").trim();
  if (!name) return null;
  if (name === "Epic") return "epic";
  const lower = name.toLowerCase();
  if (lower === "deal" || lower === "subtask" || lower.includes("bug")) return null;
  return "story";
}

export interface ProjectTargetOption {
  id: string;
  name: string;
  unit: string;
}

export interface ProjectFieldOption {
  id: string;
  name: string;
  targets: ProjectTargetOption[];
  /** Epic đang thuộc dự án này — lọc ô Epic của Story / Task. */
  epicIds: string[];
}

export interface WorkItemProjectFieldsData {
  /** false = space không có mục Dự án hoặc loại việc không dùng ô này → không hiện ô. */
  enabled: boolean;
  kind: ProjectFieldKind | null;
  /** Người xem sửa được việc này (server tính). */
  canEdit: boolean;
  projects: ProjectFieldOption[];
  /** Dự án hiện tại: Epic = dự án của chính nó; Story / Task = dự án của Epic cha. */
  projectId: string | null;
  /** Chỉ tiêu đang gắn (chỉ những chỉ tiêu thuộc dự án hiện tại). */
  targetIds: string[];
}

export const DISABLED_PROJECT_FIELDS: WorkItemProjectFieldsData = {
  enabled: false,
  kind: null,
  canEdit: false,
  projects: [],
  projectId: null,
  targetIds: [],
};

/** Id trong `ids` không nằm trong `knownIds` (chỉ tiêu lạ / của dự án khác). */
export function unknownTargetIds(knownIds: Iterable<string>, ids: readonly string[]): string[] {
  const known = new Set(knownIds);
  return ids.filter((id) => !known.has(id));
}

/** Bỏ trùng, giữ thứ tự gửi lên. */
export function uniqueIds(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

/** Dự án đang chứa Epic `epicId` (null = Epic không thuộc dự án nào / chưa chọn Epic). */
export function projectOfEpic(projects: readonly ProjectFieldOption[], epicId: string | null | undefined): string | null {
  if (!epicId) return null;
  return projects.find((p) => p.epicIds.includes(epicId))?.id ?? null;
}

/**
 * Epic chọn được ở ô Epic của Story / Task theo ô Dự án đang chọn: có dự án → chỉ Epic của dự án đó; "" (Không thuộc dự án) → Epic
 * chưa thuộc dự án nào (space chưa dùng dự án thì vẫn đủ mọi Epic như trước).
 */
export function epicsForProject<T extends { id: string }>(epics: readonly T[], projects: readonly ProjectFieldOption[], projectId: string): T[] {
  if (!projectId) {
    const inProject = new Set(projects.flatMap((p) => p.epicIds));
    return epics.filter((e) => !inProject.has(e.id));
  }
  const ids = new Set(projects.find((p) => p.id === projectId)?.epicIds ?? []);
  return epics.filter((e) => ids.has(e.id));
}

/** Đổi ô Dự án của Story / Task: Epic đang chọn không thuộc dự án mới → xoá trống ô Epic (spec mục 7). */
export function epicAfterProjectChange(projects: readonly ProjectFieldOption[], epicId: string, nextProjectId: string): string {
  if (!epicId) return epicId;
  return projectOfEpic(projects, epicId) === (nextProjectId || null) ? epicId : "";
}

export interface TargetFieldState {
  locked: boolean;
  /** Chữ hiện thay danh sách khi ô bị khoá. */
  hint: string | null;
}

/**
 * Ô Chỉ tiêu phục vụ: khoá khi chưa có dự án; Story / Task còn khoá khi chưa chọn Epic của dự án (chưa lưu dự án); dự án chưa có chỉ tiêu
 * → báo "chưa có chỉ tiêu".
 */
export function targetFieldState(input: {
  kind: ProjectFieldKind;
  projectId: string;
  /** Story / Task: dự án của Epic đang chọn (đã lưu). Epic: bỏ qua. */
  epicProjectId?: string | null;
  targetCount: number;
}): TargetFieldState {
  if (!input.projectId) return { locked: true, hint: PICK_PROJECT_FIRST };
  if (input.kind === "story" && input.epicProjectId !== input.projectId) return { locked: true, hint: PICK_EPIC_FIRST };
  if (input.targetCount === 0) return { locked: true, hint: PROJECT_HAS_NO_TARGETS };
  return { locked: false, hint: null };
}

/** Nhãn 1 dòng chỉ tiêu: tên + đơn vị (spec mục 7). */
export function targetOptionLabel(t: { name: string; unit: string }): string {
  return t.unit.trim() ? `${t.name} (${t.unit.trim()})` : t.name;
}

/** Bật / tắt 1 id trong danh sách chọn nhiều. */
export function toggleId(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}

/** Khoá 2 ô trong danh sách ô của khung chi tiết việc (không nằm trong bố cục đã lưu — luôn chèn). */
export const PROJECT_FIELD_KEY = "sys:project";
export const TARGETS_FIELD_KEY = "sys:projectTargets";

/**
 * Chèn ô Dự án + Chỉ tiêu vào danh sách ô: Epic → ngay sau Goal (không có Goal thì sau Team / Assignee / Status); Story / Task → Dự án
 * ngay trước Epic, Chỉ tiêu ngay sau Epic (chọn theo thứ tự Dự án → Epic → Chỉ tiêu); bố cục không có ô Epic → cả hai sau Product /
 * Assignee / Status. Đã có thì giữ nguyên.
 */
export function placeProjectFields<T extends { fieldKey: string }>(fields: readonly T[], kind: ProjectFieldKind, make: (fieldKey: string) => T): T[] {
  const list = fields.filter((f) => f.fieldKey !== PROJECT_FIELD_KEY && f.fieldKey !== TARGETS_FIELD_KEY);
  const indexOf = (keys: string[]) => keys.map((k) => list.findIndex((f) => f.fieldKey === k)).find((i) => i >= 0);
  const pair = [make(PROJECT_FIELD_KEY), make(TARGETS_FIELD_KEY)];
  if (kind === "story") {
    const epicAt = list.findIndex((f) => f.fieldKey === "sys:epic");
    if (epicAt >= 0) return [...list.slice(0, epicAt), pair[0], list[epicAt], pair[1], ...list.slice(epicAt + 1)];
    const anchor = indexOf(["sys:itemProduct", "sys:assignee", "sys:status"]);
    const at = anchor === undefined ? list.length : anchor + 1;
    return [...list.slice(0, at), ...pair, ...list.slice(at)];
  }
  const anchor = indexOf(["sys:goal", "sys:team", "sys:assignee", "sys:status"]);
  const at = anchor === undefined ? list.length : anchor + 1;
  return [...list.slice(0, at), ...pair, ...list.slice(at)];
}
