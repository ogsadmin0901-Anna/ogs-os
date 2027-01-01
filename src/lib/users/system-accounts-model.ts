// Mục "Tài khoản hệ thống" của tab Tài khoản & quyền (OGS-421): 5 Bot + tài khoản dịch vụ (admin hệ thống, tài khoản duyệt app…) tách
// khỏi danh sách Người dùng. THUẦN — test: system-accounts-model.test.ts.
//  - Người phụ trách / mục đích / phạm vi của 5 Bot ghi cố định (G5 — người phụ trách "Admin OS"; chữ ở messages
//    components.users.systemAccounts.bot.<vai>). Tài khoản khác: "Chưa có dữ liệu".
//  - KHÔNG lấy / trả token, secret ở đâu: chỉ thời điểm dùng gần nhất (lần chạy gần nhất).

/** 5 Bot của dây chuyền AI (thứ tự hiện). */
export const FIXED_BOT_ROLES = ["po", "dev", "review", "uiux", "tester"] as const;
export type FixedBotRole = (typeof FIXED_BOT_ROLES)[number];

export const isFixedBotRole = (role: string | null | undefined): role is FixedBotRole =>
  !!role && (FIXED_BOT_ROLES as readonly string[]).includes(role);

/** Tài khoản hệ thống = agent (có token / role SYSTEM) hoặc username hệ thống. */
export function isSystemAccount(row: { role: string; isAgent?: boolean; systemUsername?: boolean }): boolean {
  return row.role === "SYSTEM" || !!row.isAgent || !!row.systemUsername;
}

/** Tách danh sách tài khoản: Người dùng (người thật) / Tài khoản hệ thống. Giữ thứ tự. */
export function splitAccounts<T extends { isSystemAccount?: boolean }>(rows: readonly T[]): { people: T[]; system: T[] } {
  const people: T[] = [];
  const system: T[] = [];
  for (const r of rows) (r.isSystemAccount ? system : people).push(r);
  return { people, system };
}

export interface SystemAccountProfile {
  /** "adminOs" = Admin OS (5 Bot); null = Chưa có dữ liệu. */
  owner: "adminOs" | null;
  /** Khoá chữ mục đích / phạm vi (messages …bot.<vai>); null = Chưa có dữ liệu. */
  profileKey: FixedBotRole | null;
}

export function systemAccountProfile(botRole: string | null | undefined): SystemAccountProfile {
  return isFixedBotRole(botRole) ? { owner: "adminOs", profileKey: botRole } : { owner: null, profileKey: null };
}

export interface SystemAccountRow {
  id: string;
  name: string;
  username: string;
  /** Loại tài khoản (enum User.role). */
  role: string;
  v63Roles: string[];
  accountStatus: "PENDING" | "ACTIVE" | "LOCKED";
  isAgent: boolean;
  /** Vai bot (po / dev / review / uiux / tester / khác) — null = không phải bot có vai. */
  botRole: string | null;
  /** Lần chạy / hoạt động gần nhất (ISO) — null = Chưa có dữ liệu. */
  lastRunAt: string | null;
}

/** Thứ tự: 5 Bot theo FIXED_BOT_ROLES, rồi bot khác, rồi tài khoản dịch vụ — trong nhóm theo tên. */
export function sortSystemAccounts<T extends Pick<SystemAccountRow, "name" | "botRole" | "isAgent">>(rows: readonly T[]): T[] {
  const rank = (r: T) => {
    const i = r.botRole ? (FIXED_BOT_ROLES as readonly string[]).indexOf(r.botRole) : -1;
    if (i >= 0) return i;
    return r.isAgent ? FIXED_BOT_ROLES.length : FIXED_BOT_ROLES.length + 1;
  };
  return [...rows].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "vi"));
}
