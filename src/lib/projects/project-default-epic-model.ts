// OGS-163 — "Epic chung" của dự án: việc tạo trong dự án (Tạo nhanh, tab "Dự án & Việc" của khách, Áp mẫu quy trình) không bắt chọn
// nhóm việc nữa; máy chủ tự gắn việc vào nhóm (Epic) tên = tên dự án — chưa có thì tạo. Luật THUẦN, test: project-default-epic-model.test.ts.
// Phần đọc / ghi DB: src/lib/projects/project-default-epic.ts.

/** So tên nhóm với tên dự án: bỏ khoảng trắng đầu / cuối, gộp khoảng trắng, không phân biệt hoa thường. */
export function sameGroupTitle(a: string, b: string): boolean {
  const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLocaleLowerCase("vi");
  return norm(a) === norm(b);
}

/** Tên Epic chung khi phải tạo mới = tên dự án (đã bỏ khoảng trắng thừa). */
export function defaultEpicTitle(projectName: string): string {
  return projectName.trim().replace(/\s+/g, " ");
}

export type DefaultEpicChoice = { kind: "existing"; epicId: string } | { kind: "create" };

/**
 * Nhóm nhận việc mới của dự án (`groups` xếp theo thứ tự nhóm của dự án):
 *  - có nhóm tên = tên dự án → nhóm đó (nhóm đầu tiên nếu trùng nhiều);
 *  - chưa có mà dự án đã đủ số nhóm tối đa → nhóm đầu tiên;
 *  - còn lại → tạo Epic chung.
 */
export function chooseProjectDefaultEpic(
  groups: readonly { id: string; title: string }[],
  projectName: string,
  maxGroups: number,
): DefaultEpicChoice {
  const same = groups.find((g) => sameGroupTitle(g.title, projectName));
  if (same) return { kind: "existing", epicId: same.id };
  if (groups.length >= maxGroups && groups[0]) return { kind: "existing", epicId: groups[0].id };
  return { kind: "create" };
}
