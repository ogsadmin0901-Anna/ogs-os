/** Hồ sơ của người đăng nhập (getProfile). */
export interface ProfileData {
  id: string;
  name: string;
  username: string;
  role: string;
  avatarUrl: string | null;
  phone: string | null;
  jobTitle: string | null;
  contactEmail: string | null;
}

export const ROLE_BADGE: Record<string, string> = {
  ADMIN: "border-violet-200 bg-violet-50 text-violet-700",
  QA: "border-blue-200 bg-blue-50 text-blue-700",
  DEV: "border-green-200 bg-green-50 text-green-700",
  SALE: "border-amber-200 bg-amber-50 text-amber-700",
  OPERATION: "border-teal-200 bg-teal-50 text-teal-700",
  SYSTEM: "border-slate-200 bg-slate-50 text-slate-600",
};

/** Ô nhập trong các thẻ hồ sơ. */
export const FIELD_INPUT_CLASS =
  "h-9 border-slate-200 bg-white text-[13px] text-slate-800 md:text-[13px] placeholder:text-slate-400 focus-visible:border-blue-500 focus-visible:ring-blue-500/20 aria-invalid:border-red-400";
