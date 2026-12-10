// Tài khoản DUYỆT APP (Apple App Review / Google Play) — đăng nhập app Ogs OS với dữ liệu mẫu (space demo, vài việc, lịch, 1 nhóm chat).
// Cách ly khỏi dữ liệu thật (owner 2026-11-29):
//  - chỉ thấy kênh chat mình là thành viên (KHÔNG thấy / vào / nhận realtime kênh công khai của công ty);
//  - danh sách người nhắn tin chỉ gồm người cùng kênh; không nhắn riêng được cho nhân viên (và ngược lại);
//  - nhân viên không thấy tài khoản này ở ô chọn người / nhân sự / chat (nằm trong SYSTEM_USERNAMES — src/lib/system-users.ts);
//  - User.role = SYSTEM (scripts/create-review-account.ts): không nhận vai trò hệ thống nào → web không mở được menu có phân quyền.
// Space / việc / lịch vốn chỉ hiện theo thành viên → không cần chặn thêm.

export const REVIEW_USERNAMES: readonly string[] = ["appreview", "appreview.team"];

export function isReviewUsername(username: string | null | undefined): boolean {
  return Boolean(username) && REVIEW_USERNAMES.includes((username as string).toLowerCase());
}

/**
 * Điều kiện kênh hiện trong danh sách: người thường = kênh công khai của công ty (không gắn dự án — kênh dự án luôn Riêng tư, OGS-37)
 * + kênh mình tham gia; tài khoản duyệt app = chỉ kênh mình tham gia. Kênh dự án xem được nhờ quyền dự án: actions/chat getChannels.
 */
export function visibleChannelsWhere(
  userId: string,
  isReview: boolean,
): { OR: ({ type: "PUBLIC"; projectId: null } | { members: { some: { userId: string } } })[] } {
  const mine = { members: { some: { userId } } };
  return { OR: isReview ? [mine] : [{ type: "PUBLIC", projectId: null }, mine] };
}

/**
 * Chung 1 cuộc trò chuyện (nhắn riêng, thêm người vào kênh): chỉ giữa 2 người cùng loại (2 nhân viên, hoặc 2 tài khoản duyệt app) —
 * nhân viên ↔ tài khoản duyệt app thì không.
 */
export function canShareConversation(aIsReview: boolean, bIsReview: boolean): boolean {
  return aIsReview === bIsReview;
}

/** Tự vào kênh công khai / tạo kênh công khai (mọi nhân viên thấy): tài khoản duyệt app thì không. */
export function canUsePublicChannels(isReview: boolean): boolean {
  return !isReview;
}

/**
 * Space demo của tài khoản duyệt app: có thành viên và TẤT CẢ đều là tài khoản duyệt app. Không cho xoá trên web — nếu mất, người duyệt
 * Apple / Google mở app thấy Spaces / Lịch trống và từ chối app (owner 2026-11-30: space DEMO bị xoá trên prod).
 */
export function isReviewOnlySpace(memberUsernames: readonly string[]): boolean {
  return memberUsernames.length > 0 && memberUsernames.every((username) => isReviewUsername(username));
}

/** Đưa space demo xuống cuối danh sách (giữ nguyên thứ tự các space khác) — Admin thấy mọi space, đừng để space lạ đứng đầu. */
export function reviewSpacesLast<T extends { members: readonly { user: { username: string } }[] }>(spaces: readonly T[]): T[] {
  const isDemo = (space: T) => isReviewOnlySpace(space.members.map((member) => member.user.username));
  return [...spaces.filter((space) => !isDemo(space)), ...spaces.filter(isDemo)];
}
