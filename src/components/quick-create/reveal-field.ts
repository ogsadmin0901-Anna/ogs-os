// OGS-327: cuộn tới ô đang sai trong form (giữa vùng nhìn thấy) và đưa tiêu điểm vào ô đó — bấm Tạo thất bại luôn thấy được chỗ cần sửa.
// Gọi SAU khi React đã vẽ câu lỗi (trong useEffect), để cuộn đúng vị trí cuối cùng.

const FOCUSABLE = "input:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex='-1'])";

export function revealField(root: ParentNode | null | undefined, selector: string, focus = true): void {
  const el = root?.querySelector<HTMLElement>(selector);
  if (!el) return;
  const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
  if (!focus) return;
  const target = el.matches(FOCUSABLE) ? el : el.querySelector<HTMLElement>(FOCUSABLE);
  target?.focus({ preventScroll: true });
}
