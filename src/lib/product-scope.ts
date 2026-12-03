// Ngày kế hoạch của tab Roadmap — THUẦN. Ngày gõ nhầm năm (0202, 2206…) bị bỏ và hiện chip cảnh báo trên thẻ epic.

const MIN_PLAN_YEAR = 2000;
const MAX_PLAN_YEAR = 2100;

/** Ngày kế hoạch hợp lệ (năm 2000–2100); ngày gõ nhầm năm → null. */
export function validPlanDate(d: Date | null | undefined): Date | null {
  if (!d || Number.isNaN(d.getTime())) return null;
  const year = d.getUTCFullYear();
  return year >= MIN_PLAN_YEAR && year <= MAX_PLAN_YEAR ? d : null;
}

/** Ngày có giá trị nhưng bị validPlanDate loại. */
export function isRejectedPlanDate(d: Date | null | undefined): boolean {
  return !!d && validPlanDate(d) === null;
}
