// Luật THUẦN của dấu "còn tab" trên thanh cuộn ngang (OGS-100) — test: scroll-fade-model.test.ts.

export type ScrollFade = "none" | "start" | "end" | "both";

/** Sai số làm tròn của trình duyệt (px) khi so vị trí cuộn với mép. */
const EPSILON = 2;

/**
 * Mép nào còn nội dung bị che: không tràn → "none" (space ít tab không có dấu); ở đầu → "end"; ở cuối → "start"; giữa → "both".
 */
export function scrollFadeClass(scrollLeft: number, scrollWidth: number, clientWidth: number): ScrollFade {
  if (scrollWidth - clientWidth <= EPSILON) return "none";
  const atStart = scrollLeft <= EPSILON;
  const atEnd = scrollLeft + clientWidth >= scrollWidth - EPSILON;
  if (atStart) return "end";
  if (atEnd) return "start";
  return "both";
}
