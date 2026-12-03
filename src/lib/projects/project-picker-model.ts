// Ô chọn Dự án (vd gắn kênh chat với dự án — src/components/chat/chat-project-picker.tsx): dự án người dùng xem được
// trên MỌI space, nhóm theo space, tìm theo tên. Module thuần (không import db) — dùng cả client lẫn server.

export interface ProjectPickerRow {
  id: string;
  name: string;
  space: { id: string; name: string; key: string };
}

export interface ProjectPickerGroup {
  spaceId: string;
  spaceName: string;
  spaceKey: string;
  projects: { id: string; name: string }[];
}

const byName = (a: string, b: string) => a.localeCompare(b, "vi", { sensitivity: "base" });

/** Gom dự án theo space: space theo tên A→Z, dự án trong space theo tên A→Z. */
export function groupProjectsBySpace(rows: readonly ProjectPickerRow[]): ProjectPickerGroup[] {
  const groups = new Map<string, ProjectPickerGroup>();
  for (const row of rows) {
    let group = groups.get(row.space.id);
    if (!group) {
      group = { spaceId: row.space.id, spaceName: row.space.name, spaceKey: row.space.key, projects: [] };
      groups.set(row.space.id, group);
    }
    group.projects.push({ id: row.id, name: row.name });
  }
  const list = [...groups.values()];
  for (const g of list) g.projects.sort((a, b) => byName(a.name, b.name) || a.id.localeCompare(b.id));
  return list.sort((a, b) => byName(a.spaceName, b.spaceName) || a.spaceId.localeCompare(b.spaceId));
}

/** Chữ để so khi tìm: thường, bỏ dấu tiếng Việt, gộp khoảng trắng (gõ "hop thang" vẫn ra "Họp tháng"). */
export function foldSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[đĐ]/g, "d")
    .toLocaleLowerCase("vi")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Lọc theo chữ tìm: dự án có tên chứa chữ tìm; gõ đúng tên / mã space → cả space. Bỏ nhóm không còn dự án.
 * Chữ tìm trống → giữ nguyên.
 */
export function filterProjectGroups(groups: readonly ProjectPickerGroup[], query: string): ProjectPickerGroup[] {
  const q = foldSearch(query);
  if (!q) return [...groups];
  const out: ProjectPickerGroup[] = [];
  for (const g of groups) {
    const spaceHit = foldSearch(g.spaceName).includes(q) || foldSearch(g.spaceKey) === q;
    const projects = spaceHit ? g.projects : g.projects.filter((p) => foldSearch(p.name).includes(q));
    if (projects.length > 0) out.push({ ...g, projects });
  }
  return out;
}

/** Dự án theo id trong các nhóm (null = không có — vd danh sách tải lại, dự án đã bị xoá). */
export function findPickerProject(groups: readonly ProjectPickerGroup[], id: string): { id: string; name: string; spaceName: string } | null {
  for (const g of groups) {
    const p = g.projects.find((x) => x.id === id);
    if (p) return { ...p, spaceName: g.spaceName };
  }
  return null;
}
