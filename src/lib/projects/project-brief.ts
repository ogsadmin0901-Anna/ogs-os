// 2 ô chữ ở Tổng quan dự án: "What we're doing" / "Why we're doing it" (spec EXC-1827). Tiêu đề + mô tả giữ đúng tiếng Anh
// người giao viết (PO chốt G2). Không bắt buộc; cắt khoảng trắng đầu cuối, rỗng → null (ô trở về trống).

export const PROJECT_BRIEF_MAX = 5000;

export type ProjectBriefField = "whatWeDo" | "whyWeDo";

export const PROJECT_BRIEF_FIELDS: readonly { key: ProjectBriefField; title: string; description: string }[] = [
  { key: "whatWeDo", title: "What we're doing", description: "Describe this project and the work it entails." },
  { key: "whyWeDo", title: "Why we're doing it", description: "Explain why this work is happening and the reasons that are driving it." },
];

/** Giá trị ghi DB: undefined = không đổi; chuỗi chỉ có khoảng trắng / rỗng / null = xoá (null). */
export function normalizeBriefText(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const text = value.trim();
  return text.length > 0 ? text : null;
}
