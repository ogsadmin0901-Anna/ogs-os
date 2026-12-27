import { dbNameOf, PROD_DB_NAME } from "../../../prisma/db-guard";
import type { V63Role } from "./v63-model";

// 5 tài khoản test tách quyền V6.3 (OGS-166 AC8) — luật THUẦN của scripts/create-v63-test-accounts.ts (test: v63-test-accounts.test.ts).
// Mật khẩu nhập lúc chạy (không nằm trong code / log). Script chỉ chạy khi có cờ môi trường test và DB không phải DB production.

/** Cờ môi trường bắt buộc: OGS_TEST_ENV=1 (xác nhận đang trỏ tới bản test). */
export const TEST_ENV_FLAG = "OGS_TEST_ENV";

export interface TestAccount {
  username: string;
  name: string;
  role: V63Role;
}

/** Tên đăng nhập cố định → chạy lại không tạo trùng (cập nhật mật khẩu + vai trò). */
export const V63_TEST_ACCOUNTS: readonly TestAccount[] = [
  { username: "v63.ceo", name: "Test CEO (V6.3)", role: "ceo" },
  { username: "v63.mgr", name: "Test Commercial Manager (V6.3)", role: "mgr" },
  { username: "v63.staff", name: "Test Commercial Staff (V6.3)", role: "staff" },
  { username: "v63.fin", name: "Test Finance (V6.3)", role: "fin" },
  { username: "v63.ppl", name: "Test People (V6.3)", role: "ppl" },
  // OGS-226: vai gộp Tài chính & Nhân sự.
  { username: "v63.finppl", name: "Test Tài chính & Nhân sự (V6.3)", role: "finppl" },
  // OGS-226 v2 tạo cho vai Sales & Operation; OGS-272 bỏ vai đó → giữ tên đăng nhập, đổi sang Quản lý kinh doanh thứ 2 của team (thử
  // Manager gửi OT, Manager khác duyệt).
  { username: "v63.salesops", name: "Test Quản lý kinh doanh 2 (V6.3)", role: "mgr" },
];

/** Team test: manager = tài khoản mgr; mgr + staff + Quản lý kinh doanh 2 (v63.salesops — OGS-272) thuộc team. */
export const V63_TEST_TEAM = {
  name: "Team Commercial (test V6.3)",
  managerUsername: "v63.mgr",
  memberUsernames: ["v63.mgr", "v63.staff", "v63.salesops"],
} as const;

/** Dữ liệu giả: phòng ban + hồ sơ nhân viên cho 5 tài khoản (để /me có department_id, employment_status). */
export const V63_TEST_DEPARTMENT = "Phòng thử V6.3 (dữ liệu giả)";

/** Lý do TỪ CHỐI chạy (null = được chạy). */
export function v63TestAccountsRefusal(env: Readonly<Record<string, string | undefined>>): string | null {
  if (env[TEST_ENV_FLAG] !== "1") return `thiếu cờ môi trường ${TEST_ENV_FLAG}=1 (xác nhận đang chạy trên bản test)`;
  const url = env.DATABASE_URL;
  if (!url) return "DATABASE_URL trống";
  const name = dbNameOf(url);
  if (!name) return "không đọc được tên DB trong DATABASE_URL";
  if (name === PROD_DB_NAME) return `DB "${name}" là DB production — chỉ chạy trên bản test`;
  return null;
}

export const PASSWORD_MIN_LENGTH = 8;

/** Kiểm mật khẩu nhập 2 lần (null = hợp lệ). Câu báo KHÔNG chứa mật khẩu. */
export function testPasswordProblem(password: string, confirm: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) return `mật khẩu cần ít nhất ${PASSWORD_MIN_LENGTH} ký tự`;
  if (/\s/.test(password)) return "mật khẩu không được có khoảng trắng";
  if (password !== confirm) return "2 lần nhập không khớp";
  return null;
}
