// Bộ lọc PIC trên tab Khách hàng (EXC-1987): danh sách người trong ô lọc + chọn khách theo người phụ trách.
// Thuần (không DB) — trang server truyền id tài khoản hệ thống, bảng khách gọi lại để lọc ngay trên trình duyệt.

export interface PicPerson {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

/**
 * Người trong ô lọc PIC: thành viên space + người đang phụ trách ít nhất 1 khách dù đã rời space (spec EXC-1987 mục 7 — để không
 * sót khách). Bỏ tài khoản hệ thống (bot, admin) theo `excludedIds`. Mỗi người 1 lần, xếp theo tên.
 */
export function customerPicPeople(
  members: readonly PicPerson[],
  customers: readonly { owner: { id: string; name: string } | null }[],
  excludedIds: ReadonlySet<string> = new Set(),
): PicPerson[] {
  const byId = new Map<string, PicPerson>();
  for (const m of members) if (!byId.has(m.id)) byId.set(m.id, { id: m.id, name: m.name, avatarUrl: m.avatarUrl ?? null });
  for (const c of customers) {
    if (c.owner && !byId.has(c.owner.id)) byId.set(c.owner.id, { id: c.owner.id, name: c.owner.name, avatarUrl: null });
  }
  return [...byId.values()]
    .filter((p) => !excludedIds.has(p.id))
    .sort((a, b) => a.name.localeCompare(b.name, "vi") || a.id.localeCompare(b.id));
}

/**
 * Khách có khớp ô lọc PIC không — `picIds` rỗng = chưa lọc (mọi khách đều khớp, kể cả khách chưa có PIC); chọn nhiều người →
 * khách do BẤT KỲ người nào trong đó phụ trách (OGS-133).
 */
export function matchesCustomerPic(customer: { owner: { id: string } | null }, picIds: readonly string[]): boolean {
  return picIds.length === 0 || (!!customer.owner && picIds.includes(customer.owner.id));
}
