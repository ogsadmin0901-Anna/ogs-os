/**
 * OGS-279: thang cỡ chữ của nội dung Markdown dựng bằng React (bộ nhớ công ty, tài liệu dự án, khung vai trò, trang công ty). Cùng số với
 * lớp .os-md của RichTextEditor (src/app/globals.css): tiêu đề việc / trang luôn to hơn H1; H1 18px > H2 16px đậm > H3 15px đậm, chữ
 * thân 15px, chữ phụ 13px. Chuỗi class viết đủ để Tailwind quét thấy.
 */
export const MD_SCALE = {
  body: "text-[15px] leading-relaxed",
  h1: "text-[18px] font-bold leading-snug",
  h2: "text-[16px] font-bold leading-snug",
  h3: "text-[15px] font-bold leading-snug",
  /** Chữ phụ trong nội dung (bảng, mã) — 13px. */
  small: "text-[13px]",
} as const;

/** Lớp cỡ chữ cho tiêu đề Markdown cấp 1 / 2 / 3+ (cấp 4–6 dùng cỡ H3). */
export function mdHeadingClass(level: number): string {
  if (level <= 1) return MD_SCALE.h1;
  if (level === 2) return MD_SCALE.h2;
  return MD_SCALE.h3;
}
