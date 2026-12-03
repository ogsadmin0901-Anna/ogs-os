// Người trong dự án = PIC, người tạo, người tham gia (EXC-1788). Luật THUẦN (không db) — server + giao diện + test dùng chung.
// Owner 2026-11-27: "Của tôi" = dự án mình PIC / tạo / tham gia; trong dự án quyền "full hết, không cần phân quyền": người trong dự án
// sửa dự án, gắn / bỏ epic, đổi thứ tự, thêm việc, đổi người làm và XOÁ US / Task / Epic thuộc dự án. Xoá CẢ dự án vẫn = người tạo /
// PIC / Owner, Quản lý space. Bot (token agent) KHÔNG được thêm quyền nào qua danh sách người tham gia (`isHuman` = false).
// Phần cần db (nạp dự án của việc, kiểm người thật): src/lib/projects/project-item-access.ts. Test: project-participation.test.ts.

/** Người liên quan tới 1 dự án. `memberIds` chỉ cần có người đang xét (không cần cả danh sách). */
export interface ProjectPeople {
  ownerId: string | null;
  createdById: string | null;
  memberIds: readonly string[];
}

/** Quyền việc trong space của người gọi (SpaceAccessInfo có sẵn các cờ này). */
export interface ProjectRightFlags {
  /** "Sửa việc của người khác" (issue.edit). */
  canEdit: boolean;
  /** "Sửa việc của mình" (issue.edit_own) — Người xem không có. */
  canEditOwn: boolean;
  /** "Xoá việc của người khác" (issue.delete). */
  canDelete: boolean;
  /** "Xoá việc của mình" (issue.delete_own). */
  canDeleteOwn: boolean;
}

/** `userId` là PIC / người tạo / người tham gia của dự án. Id trống → false. */
export function isMyProject(project: ProjectPeople, userId: string): boolean {
  if (!userId) return false;
  return project.ownerId === userId || project.createdById === userId || project.memberIds.includes(userId);
}

/**
 * Sửa được dự án (ô của dự án, gắn / bỏ epic, đổi thứ tự, thêm việc, chỉ tiêu, check-in…): "Sửa việc của người khác" là được; không
 * thì cần "Sửa việc của mình" VÀ là PIC / người tạo (như trước) hoặc người tham gia là người thật.
 */
export function canEditProjectAs(flags: ProjectRightFlags, me: string, project: ProjectPeople, isHuman: boolean): boolean {
  if (flags.canEdit) return true;
  if (!flags.canEditOwn || !me) return false;
  if (project.ownerId === me || project.createdById === me) return true;
  return isHuman && project.memberIds.includes(me);
}

/** Xoá CẢ dự án: "Xoá việc của người khác" là được; không thì "Xoá việc của mình" VÀ là người tạo, hoặc PIC là người thật. */
export function canDeleteProjectAs(flags: ProjectRightFlags, me: string, project: ProjectPeople, isHuman: boolean): boolean {
  if (flags.canDelete) return true;
  if (!flags.canDeleteOwn || !me) return false;
  if (project.createdById === me) return true;
  return isHuman && project.ownerId === me;
}

/**
 * Việc thuộc dự án (epic của dự án + việc con trực tiếp của nó) tính là "của mình" với người trong dự án là người thật — rồi luật "của
 * mình" chung quyết (issue.edit_own / issue.delete_own: Thành viên có, Người xem không). Bot → false.
 */
export function projectItemCountsAsOwn(project: ProjectPeople, me: string, isHuman: boolean): boolean {
  return isHuman && isMyProject(project, me);
}

/** Id các việc trong `items` thuộc dự án: chính nó là epic trong `projectEpicIds`, hoặc cha trực tiếp là epic đó. */
export function projectItemIdsIn(
  items: readonly { id: string; parentId: string | null | undefined }[],
  projectEpicIds: ReadonlySet<string>,
): Set<string> {
  return new Set(items.filter((i) => projectEpicIds.has(i.id) || (!!i.parentId && projectEpicIds.has(i.parentId))).map((i) => i.id));
}

/**
 * Mọi người trong dự án theo thứ tự hiện: PIC, người tạo, rồi người tham gia đã lưu — không trùng. Hộp "Sửa" luôn hiện PIC + người tạo
 * (khoá), nên dòng "Người tham gia" ở trang dự án và bộ lọc "PIC / Tham gia" cũng tính họ (owner 2026-11-27: dự án cũ chưa lưu ai).
 */
export function projectPeopleIds(project: ProjectPeople): string[] {
  const out: string[] = [];
  for (const id of [project.ownerId, project.createdById, ...project.memberIds]) {
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

/** Như projectPeopleIds nhưng với người (có tên / ảnh) — để hiện. THUẦN. */
export function projectPeopleList<T extends { id: string }>(owner: T | null, creator: T | null, members: readonly T[]): T[] {
  const out: T[] = [];
  for (const person of [owner, creator, ...members]) {
    if (person && !out.some((p) => p.id === person.id)) out.push(person);
  }
  return out;
}
