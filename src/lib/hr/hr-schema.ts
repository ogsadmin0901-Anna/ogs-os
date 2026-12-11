import { z } from "zod";
import {
  ASSIGNMENT_ROLES,
  CONTRACT_TYPES,
  EMPLOYEE_STATUSES,
  GENDERS,
  HR_MSG,
  parseYmd,
} from "@/lib/hr/hr-model";
import { MAX_SECONDARY_DEPARTMENTS } from "@/lib/hr/org-model";

// Kiểm dữ liệu gửi lên các action Nhân sự (OGS-13). Thuần (zod) — server parse lại mọi thứ, không tin client.

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
/** Id tuỳ chọn: "" / null / undefined → null. */
const optionalId = z
  .string()
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || ID_RE.test(v), "Mã không hợp lệ");
const requiredId = z.string().regex(ID_RE, "Mã không hợp lệ");

/** Chữ tuỳ chọn: bỏ khoảng trắng 2 đầu, rỗng → null. */
const text = (max: number, label: string) =>
  z
    .string()
    .max(max * 2)
    .nullish()
    .transform((v) => (v ?? "").trim())
    .refine((v) => v.length <= max, `${label} tối đa ${max} ký tự`)
    .transform((v) => (v ? v : null));

/** Ngày "YYYY-MM-DD" tuỳ chọn (rỗng → null). */
const optionalDay = (label: string) =>
  z
    .string()
    .nullish()
    .transform((v, ctx): Date | null => {
      if (!v) return null;
      const d = parseYmd(v);
      if (!d) {
        ctx.addIssue({ code: "custom", message: `${label} không hợp lệ` });
        return z.NEVER;
      }
      return d;
    });

const phone = (label: string) =>
  text(20, label).refine((v) => v === null || /^[0-9+().\s-]{6,20}$/.test(v), `${label} không hợp lệ`);

export const personalSchema = z.object({
  birthDate: optionalDay("Ngày sinh"),
  gender: z
    .string()
    .nullish()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || (GENDERS as readonly string[]).includes(v), "Giới tính không hợp lệ"),
  idNumber: text(20, "Số CCCD").refine((v) => v === null || /^[0-9A-Za-z]{6,20}$/.test(v), "Số CCCD không hợp lệ"),
  idIssuedDate: optionalDay("Ngày cấp CCCD"),
  idIssuedPlace: text(200, "Nơi cấp"),
  address: text(500, "Địa chỉ"),
  personalPhone: phone("SĐT cá nhân"),
  personalEmail: text(255, "Email cá nhân").refine(
    (v) => v === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
    "Email cá nhân không hợp lệ",
  ),
  emergencyName: text(120, "Tên người liên hệ"),
  emergencyRelation: text(60, "Quan hệ"),
  emergencyPhone: phone("SĐT người liên hệ"),
  bankName: text(120, "Tên ngân hàng"),
  bankAccount: text(40, "Số tài khoản"),
  bankHolder: text(120, "Chủ tài khoản"),
});
export type PersonalInput = z.infer<typeof personalSchema>;

/**
 * 1 dòng phân công ở Bước 3 (OGS-94): 1 kênh + nhiều ngành + vai trò. Server tách thành từng cặp kênh × ngành khi lưu.
 * OGS-140: không ngành = cả kênh; kênh rỗng = dòng chưa chọn kênh (server bỏ qua).
 */
export const assignmentRowSchema = z.object({
  channelId: z.union([z.literal(""), requiredId]),
  industryIds: z.array(requiredId).max(100, "Tối đa 100 ngành hàng mỗi dòng"),
  role: z.enum(ASSIGNMENT_ROLES),
});

export const employeeSaveSchema = z.object({
  id: optionalId,
  code: z.string().max(60).transform((v) => v.trim()).refine((v) => v.length > 0, HR_MSG.codeRequired).refine((v) => v.length <= 30, "Mã NV tối đa 30 ký tự"),
  fullName: z.string().max(240).transform((v) => v.trim()).refine((v) => v.length > 0, HR_MSG.fullNameRequired).refine((v) => v.length <= 120, "Họ tên tối đa 120 ký tự"),
  workEmail: z
    .string()
    .max(300)
    .transform((v) => v.trim().toLowerCase())
    .refine((v) => v.length > 0, HR_MSG.emailRequired)
    .refine((v) => v.length <= 255 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), HR_MSG.emailInvalid),
  status: z.enum(EMPLOYEE_STATUSES),
  startDate: optionalDay("Ngày vào làm"),
  departmentId: optionalId,
  /** Phòng kiêm nhiệm (OGS-21) — server bỏ trùng + bỏ phòng chính. */
  secondaryDepartmentIds: z.array(requiredId).max(MAX_SECONDARY_DEPARTMENTS, `Tối đa ${MAX_SECONDARY_DEPARTMENTS} phòng kiêm nhiệm`).default([]),
  jobTitleId: optionalId,
  levelId: optionalId,
  /** Loại nhân sự (OGS-89), không bắt buộc. */
  employeeTypeId: optionalId,
  managerId: optionalId,
  secondaryManagerIds: z.array(requiredId).max(20, "Tối đa 20 báo cáo phụ"),
  assignments: z.array(assignmentRowSchema).max(100, "Tối đa 100 dòng phân công"),
  personal: personalSchema,
  account: z.object({
    create: z.boolean(),
    password: z.string().max(200).optional(),
  }),
});
export type EmployeeSaveInput = z.input<typeof employeeSaveSchema>;
export type EmployeeSaveData = z.output<typeof employeeSaveSchema>;

export const contractSaveSchema = z
  .object({
    id: optionalId,
    employeeId: requiredId,
    type: z.enum(CONTRACT_TYPES),
    number: text(60, "Số hợp đồng"),
    startDate: optionalDay("Ngày bắt đầu").refine((v) => v !== null, "Nhập ngày bắt đầu"),
    endDate: optionalDay("Ngày kết thúc"),
    note: text(1000, "Ghi chú"),
  })
  .refine((v) => !v.endDate || !v.startDate || v.endDate.getTime() >= v.startDate.getTime(), {
    message: "Ngày kết thúc phải sau ngày bắt đầu",
  });
export type ContractSaveInput = z.input<typeof contractSaveSchema>;

export const catalogItemSchema = z.object({
  name: z
    .string()
    .max(240)
    .transform((v) => v.trim().replace(/\s+/g, " "))
    .refine((v) => v.length > 0, "Nhập tên")
    .refine((v) => v.length <= 120, "Tên tối đa 120 ký tự"),
  sortOrder: z.number().int().min(0).max(100000).optional(),
  /** Phòng ban: phòng cha. */
  parentId: optionalId.optional(),
  /** Cấp bậc: thứ hạng. */
  rank: z.number().int().min(-1000).max(1000).optional(),
  /** Phòng ban: Trưởng phòng (OGS-21) — null = bỏ trống, không gửi = giữ nguyên. */
  headEmployeeId: optionalId.optional(),
  /** Chức danh: phòng ban (OGS-89) — null = chưa gắn phòng, không gửi = giữ nguyên. */
  departmentId: optionalId.optional(),
});
export type CatalogItemInput = z.input<typeof catalogItemSchema>;
