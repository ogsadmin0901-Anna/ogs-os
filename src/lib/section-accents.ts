// Bảng màu accent cho section header trong detail/side-panel.
// Tông "tươi vừa phải": bar màu rõ + nhãn màu đậm vừa + nền header tint nhạt — sạch, không chói.
// Dùng full literal class để Tailwind JIT nhận diện.
export const SECTION_ACCENTS = {
  blue: { bar: "bg-blue-500", label: "text-blue-700", head: "bg-blue-50/60" },
  amber: { bar: "bg-amber-500", label: "text-amber-700", head: "bg-amber-50/60" },
  emerald: { bar: "bg-emerald-500", label: "text-emerald-700", head: "bg-emerald-50/60" },
  violet: { bar: "bg-violet-500", label: "text-violet-700", head: "bg-violet-50/60" },
  rose: { bar: "bg-rose-500", label: "text-rose-700", head: "bg-rose-50/60" },
  cyan: { bar: "bg-cyan-500", label: "text-cyan-700", head: "bg-cyan-50/60" },
  indigo: { bar: "bg-indigo-500", label: "text-indigo-700", head: "bg-indigo-50/60" },
  slate: { bar: "bg-slate-400", label: "text-slate-500", head: "bg-slate-50/50" },
} as const;

export type SectionAccent = keyof typeof SECTION_ACCENTS;

/** Lấy bộ class cho 1 accent (fallback blue). */
export function sectionAccent(accent: SectionAccent | undefined): (typeof SECTION_ACCENTS)[SectionAccent] {
  return SECTION_ACCENTS[accent ?? "blue"] ?? SECTION_ACCENTS.blue;
}
