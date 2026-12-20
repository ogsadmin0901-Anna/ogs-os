import { dbNameOf, PROD_DB_NAME } from "../../../prisma/db-guard";

// Tạo tài khoản CEO đầu tiên cho DB mới (OGS-168 v2, Anna 19/12) — luật THUẦN của scripts/create-first-ceo.ts (test: first-ceo-model.test.ts).
// Chạy kiểu script test của OGS-166 (v63TestAccountsRefusal): bắt buộc cờ môi trường riêng, từ chối DB production (production đã có CEO);
// mật khẩu nhập lúc chạy (không nằm trong code / log / biến môi trường).

/** Cờ môi trường bắt buộc: OGS_BOOTSTRAP_CEO=1 (tách khỏi OGS_TEST_ENV để không lẫn với tài khoản test). */
export const FIRST_CEO_FLAG = "OGS_BOOTSTRAP_CEO";
/** Tên đăng nhập / tên hiển thị của CEO lấy từ biến môi trường (không có thì script hỏi). */
export const FIRST_CEO_USERNAME_ENV = "FIRST_CEO_USERNAME";
export const FIRST_CEO_NAME_ENV = "FIRST_CEO_NAME";

/** Lý do TỪ CHỐI chạy theo môi trường (null = được chạy). */
export function firstCeoEnvRefusal(env: Readonly<Record<string, string | undefined>>): string | null {
  if (env[FIRST_CEO_FLAG] !== "1") return `thiếu cờ môi trường ${FIRST_CEO_FLAG}=1 (xác nhận cố ý tạo tài khoản CEO đầu tiên)`;
  const url = env.DATABASE_URL;
  if (!url) return "DATABASE_URL trống";
  const name = dbNameOf(url);
  if (!name) return "không đọc được tên DB trong DATABASE_URL";
  if (name === PROD_DB_NAME) return `DB "${name}" là DB production — script chỉ dùng cho database mới (không phải production)`;
  return null;
}

/** Tên đăng nhập: chữ thường, số, dấu . _ - ; 3–50 ký tự (cùng giới hạn độ dài form tạo user). null = không hợp lệ. */
export function normalizeCeoUsername(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const username = raw.trim().toLowerCase();
  return /^[a-z0-9._-]{3,50}$/.test(username) ? username : null;
}

/** Tên hiển thị: bỏ khoảng trắng thừa; 1–100 ký tự. null = không hợp lệ. */
export function normalizeCeoName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.replace(/\s+/g, " ").trim();
  return name.length >= 1 && name.length <= 100 ? name : null;
}

export interface FirstCeoDbState {
  /** Số tài khoản ĐANG HOẠT ĐỘNG giữ vai trò CEO (cũ "ceo" hoặc V6.3 "v63_ceo"). */
  activeCeoCount: number;
  /** Tên đăng nhập đã có người dùng. */
  usernameTaken: boolean;
  /** Đã có role v63_ceo (file SQL OGS-166 / seed đã chạy). */
  hasV63CeoRole: boolean;
}

/** Lý do TỪ CHỐI theo dữ liệu DB (null = được tạo). Đã có CEO đang hoạt động → không tạo thêm; không đổi tài khoản có sẵn thành CEO. */
export function firstCeoDbRefusal(state: FirstCeoDbState): string | null {
  if (!state.hasV63CeoRole) return "chưa có vai trò CEO (V6.3) — chạy phát hành (db push + prisma/sql) hoặc seed RBAC trước";
  if (state.activeCeoCount > 0) {
    return `DB đã có ${state.activeCeoCount} tài khoản CEO đang hoạt động — script chỉ tạo CEO đầu tiên; CEO hiện có tự thêm người ở trang Users`;
  }
  if (state.usernameTaken) return "tên đăng nhập đã có người dùng — chọn tên khác (script không tạo trùng, không đổi tài khoản có sẵn thành CEO)";
  return null;
}
