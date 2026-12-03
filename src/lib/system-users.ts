// Tài khoản hệ thống (owner 2026-11-04: "user admin là hệ thống, không phải nhân viên"): KHÔNG hiện ở ô chọn người (PIC, người
// phụ trách, người tham dự, lead…) và các phần nhân sự (sơ đồ tổ chức, đánh giá, thử việc, chấm công, BXH). Vẫn đăng nhập,
// làm admin, và vẫn hiện ở dữ liệu đã có (người tạo, nhật ký, việc đã giao trước đây).
// Mặc định username "admin"; thêm tài khoản khác qua biến môi trường SYSTEM_USERNAMES (phân tách bằng dấu phẩy).
// Bot AI (User.role SYSTEM, có AgentToken) cũng là tài khoản hệ thống: ẩn khỏi ô chọn người / nhân sự như admin; riêng danh
// sách người nhắn tin (chatPeopleWhere) VẪN có bot để mọi người nhắn được cho trợ lý.

import { REVIEW_USERNAMES } from "@/lib/review-accounts";

// Tài khoản duyệt app (src/lib/review-accounts.ts) luôn là tài khoản hệ thống: nhân viên không thấy ở ô chọn người / nhân sự / chat.
export const SYSTEM_USERNAMES: readonly string[] = [
  ...(process.env.SYSTEM_USERNAMES ?? "admin")
    .split(",")
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean),
  ...REVIEW_USERNAMES,
];

export function isSystemUsername(username: string | null | undefined): boolean {
  return Boolean(username) && SYSTEM_USERNAMES.includes((username as string).toLowerCase());
}

type HumanWhere = { username: { notIn: string[] }; role: { not: "SYSTEM" } };

/** Điều kiện Prisma trên bảng User: chỉ nhân viên thật (bỏ tài khoản hệ thống: username trong SYSTEM_USERNAMES + bot role SYSTEM). */
export function humanUserWhere(): HumanWhere {
  return { username: { notIn: [...SYSTEM_USERNAMES] }, role: { not: "SYSTEM" } };
}

/** Như humanUserWhere nhưng giữ chính người xem (vd admin xem lịch của mình vẫn thấy "Tôi" kèm avatar). */
export function humanOrSelfWhere(selfId: string): { OR: [HumanWhere, { id: string }] } {
  return { OR: [humanUserWhere(), { id: selfId }] };
}

/** Điều kiện Prisma trên bảng User: chỉ tài khoản hệ thống (để tra id khi danh sách đã nạp không có username). */
export function systemUserWhere(): { OR: [{ username: { in: string[] } }, { role: "SYSTEM" }] } {
  return { OR: [{ username: { in: [...SYSTEM_USERNAMES] } }, { role: "SYSTEM" }] };
}

/** Danh sách người nhắn tin (chat): bỏ tài khoản admin hệ thống, GIỮ bot (role SYSTEM) để mọi người nhắn được cho trợ lý. */
export function chatPeopleWhere(): { username: { notIn: string[] } } {
  return { username: { notIn: [...SYSTEM_USERNAMES] } };
}

/** Bỏ người có id trong `excluded` (vd id tài khoản hệ thống) — giữ nguyên thứ tự, không sửa mảng gốc. */
export function withoutPeople<T extends { id: string }>(people: readonly T[], excluded: ReadonlySet<string>): T[] {
  return excluded.size === 0 ? [...people] : people.filter((person) => !excluded.has(person.id));
}

/**
 * Ô chọn PIC dự án / người làm (owner 2026-11-09): người thật trước, rồi bot AI (`agentIds` — user có token agent còn hiệu lực) đánh
 * dấu `isAgent` để ô chọn xếp vào nhóm "Agent" riêng. Tài khoản hệ thống khác (`systemIds`, vd admin) vẫn bỏ. Giữ thứ tự trong
 * từng nhóm, không sửa mảng gốc. Các chỗ khác (sơ đồ tổ chức, chấm công, đánh giá, BXH…) vẫn chỉ người thật — không dùng hàm này.
 */
export function withAgentsMarked<T extends { id: string }>(
  people: readonly T[],
  systemIds: ReadonlySet<string>,
  agentIds: ReadonlySet<string>,
): (T & { isAgent: boolean })[] {
  const humans = people.filter((p) => !agentIds.has(p.id) && !systemIds.has(p.id)).map((p) => ({ ...p, isAgent: false }));
  const agents = people.filter((p) => agentIds.has(p.id)).map((p) => ({ ...p, isAgent: true }));
  return [...humans, ...agents];
}

/**
 * Danh sách chọn người + người đang được chọn nếu chưa có trong danh sách (vd việc đã giao cho tài khoản hệ thống / người
 * đã rời space) → ô chọn vẫn hiện đúng giá trị hiện tại, nhưng người đó không được mời chọn ở chỗ khác.
 */
export function withCurrentPerson<T extends { id: string }>(people: readonly T[], current: NoInfer<T> | null | undefined): T[] {
  return current && !people.some((person) => person.id === current.id) ? [...people, current] : [...people];
}
