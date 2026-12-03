// Nhãn vai trò cạnh tên người trong Chat (thanh bên tin nhắn riêng, hộp thành viên kênh). Bot (role SYSTEM) hiện "AGENT" — người dùng
// không cần biết tên vai trò kỹ thuật. THUẦN.

const ROLE_BADGE_CLASS: Readonly<Record<string, string>> = {
  ADMIN: "bg-violet-100 text-violet-600",
  QA: "bg-blue-100 text-blue-600",
  DEV: "bg-green-100 text-green-600",
  SALE: "bg-amber-100 text-amber-600",
  OPERATION: "bg-teal-100 text-teal-600",
  SYSTEM: "bg-slate-100 text-slate-600",
};

const ROLE_BADGE_TEXT: Readonly<Record<string, string>> = { SYSTEM: "AGENT" };

export function roleBadgeClass(role: string, fallback = "bg-slate-100 text-slate-500"): string {
  return ROLE_BADGE_CLASS[role] ?? fallback;
}

export function roleBadgeText(role: string): string {
  return ROLE_BADGE_TEXT[role] ?? role;
}
