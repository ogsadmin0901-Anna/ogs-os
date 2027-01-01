import { z } from "zod";
import { parseYmd } from "@/lib/hr/hr-model";
import {
  DEPENDENTS_MAX,
  formatMoney,
  MONEY_MAX,
  parseMoney,
  REASON_MAX,
  SALARY_FIELD_LABEL,
  SALARY_MSG,
  TAX_FIELD_LABEL,
} from "@/lib/hr/salary-model";
import { BONUS_NOTE_MAX, INSURANCE_KINDS, parseRate, POLICY_CONTENT_MAX, SALARY_POLICY_TYPES } from "@/lib/hr/salary-board-model";

// Kiểm dữ liệu gửi lên action lương (OGS-68). Thuần (zod) — server parse lại mọi thứ, không tin client (kể cả Gross: luôn tự tính).

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const requiredId = z.string().regex(ID_RE, "Mã không hợp lệ");

/** Ô tiền: chữ có chấm nghìn hoặc số; rỗng → 0. */
const money = (label: string) =>
  z.union([z.string().max(40), z.number(), z.null(), z.undefined()]).transform((v, ctx): number => {
    const n = parseMoney(v);
    if (n === null) {
      ctx.addIssue({ code: "custom", message: `${label} phải là số tiền từ 0 đến ${formatMoney(MONEY_MAX)}` });
      return z.NEVER;
    }
    return n;
  });

/** Ô tiền tuỳ chọn: rỗng → null (chưa nhập). */
const optionalMoney = (label: string) =>
  z.union([z.string().max(40), z.number(), z.null(), z.undefined()]).transform((v, ctx): number | null => {
    if (v == null || (typeof v === "string" && !v.trim())) return null;
    const n = parseMoney(v);
    if (n === null) {
      ctx.addIssue({ code: "custom", message: `${label} phải là số tiền từ 0 đến ${formatMoney(MONEY_MAX)}` });
      return z.NEVER;
    }
    return n;
  });

const text = (max: number, label: string) =>
  z
    .string()
    .max(max * 2)
    .nullish()
    .transform((v) => (v ?? "").trim())
    .refine((v) => v.length <= max, `${label} tối đa ${max} ký tự`);

export const salaryAddSchema = z.object({
  employeeId: requiredId,
  effectiveFrom: z
    .string()
    .nullish()
    .transform((v, ctx): Date => {
      const d = v ? parseYmd(v) : null;
      if (!d) {
        ctx.addIssue({ code: "custom", message: v ? `${SALARY_FIELD_LABEL.effectiveFrom} không hợp lệ` : SALARY_MSG.effectiveRequired });
        return z.NEVER;
      }
      return d;
    }),
  baseSalary: money(SALARY_FIELD_LABEL.baseSalary),
  phoneAllowance: money(SALARY_FIELD_LABEL.phoneAllowance),
  travelAllowance: money(SALARY_FIELD_LABEL.travelAllowance),
  mealAllowance: money(SALARY_FIELD_LABEL.mealAllowance),
  reason: text(REASON_MAX, SALARY_FIELD_LABEL.reason).refine((v) => v.length > 0, SALARY_MSG.reasonRequired),
  // OGS-422: thưởng / commission (trống được) + người duyệt (chỉ ghi lại, trống được).
  bonusAmount: optionalMoney(SALARY_FIELD_LABEL.bonusAmount),
  bonusNote: text(BONUS_NOTE_MAX, SALARY_FIELD_LABEL.bonusNote).transform((v) => v || null),
  approvedById: z
    .union([z.string().max(40), z.null(), z.undefined()])
    .transform((v) => (v ?? "").trim() || null)
    .refine((v) => v === null || ID_RE.test(v), SALARY_MSG.approverNotFound),
});
export type SalaryAddInput = z.input<typeof salaryAddSchema>;
export type SalaryAddData = z.output<typeof salaryAddSchema>;

export const taxInsuranceSchema = z.object({
  employeeId: requiredId,
  taxCode: text(20, TAX_FIELD_LABEL.taxCode)
    .refine((v) => v === "" || /^[0-9][0-9-]{7,19}$/.test(v), `${TAX_FIELD_LABEL.taxCode} chỉ gồm số (có thể có dấu -)`)
    .transform((v) => v || null),
  dependents: z
    .union([z.string().max(10), z.number(), z.null(), z.undefined()])
    .transform((v, ctx): number => {
      const raw = typeof v === "string" ? v.trim() : v;
      if (raw == null || raw === "") return 0;
      const n = typeof raw === "number" ? raw : /^\d+$/.test(raw) ? Number(raw) : NaN;
      if (!Number.isInteger(n) || n < 0 || n > DEPENDENTS_MAX) {
        ctx.addIssue({ code: "custom", message: `${TAX_FIELD_LABEL.dependents} là số nguyên từ 0 đến ${DEPENDENTS_MAX}` });
        return z.NEVER;
      }
      return n;
    }),
  socialInsuranceNumber: text(20, TAX_FIELD_LABEL.socialInsuranceNumber)
    .refine((v) => v === "" || /^[0-9A-Za-z-]{6,20}$/.test(v), `${TAX_FIELD_LABEL.socialInsuranceNumber} không hợp lệ`)
    .transform((v) => v || null),
  insuranceSalary: optionalMoney(TAX_FIELD_LABEL.insuranceSalary),
});
export type TaxInsuranceInput = z.input<typeof taxInsuranceSchema>;
export type TaxInsuranceData = z.output<typeof taxInsuranceSchema>;

/** Ngày hiệu lực bắt buộc (YYYY-MM-DD) → Date. */
const requiredDate = z
  .string()
  .nullish()
  .transform((v, ctx): Date => {
    const d = v ? parseYmd(v) : null;
    if (!d) {
      ctx.addIssue({ code: "custom", message: v ? `${SALARY_FIELD_LABEL.effectiveFrom} không hợp lệ` : SALARY_MSG.effectiveRequired });
      return z.NEVER;
    }
    return d;
  });

/** OGS-422: thêm 1 bản chính sách (lương tháng 13 / phúc lợi / incentive). Sửa = thêm bản mới. */
export const salaryPolicySchema = z.object({
  type: z.enum(SALARY_POLICY_TYPES, { error: SALARY_MSG.policyTypeInvalid }),
  content: z
    .string()
    .max(POLICY_CONTENT_MAX * 2)
    .nullish()
    .transform((v) => (v ?? "").trim())
    .refine((v) => v.length > 0, SALARY_MSG.policyContentRequired)
    .refine((v) => v.length <= POLICY_CONTENT_MAX, `Nội dung tối đa ${POLICY_CONTENT_MAX} ký tự`),
  effectiveDate: requiredDate,
});
export type SalaryPolicyInput = z.input<typeof salaryPolicySchema>;

const rate = z.union([z.string().max(20), z.number(), z.null(), z.undefined()]).transform((v, ctx): number => {
  const n = parseRate(v);
  if (n === null) {
    ctx.addIssue({ code: "custom", message: SALARY_MSG.rateInvalid });
    return z.NEVER;
  }
  return n;
});

/** OGS-422: thêm 1 bản tỷ lệ BH (phần NLĐ + phần công ty, %). Sửa = thêm bản mới. */
export const insuranceRateSchema = z.object({
  kind: z.enum(INSURANCE_KINDS, { error: SALARY_MSG.insuranceKindInvalid }),
  employeeRate: rate,
  employerRate: rate,
  effectiveDate: requiredDate,
});
export type InsuranceRateInput = z.input<typeof insuranceRateSchema>;
