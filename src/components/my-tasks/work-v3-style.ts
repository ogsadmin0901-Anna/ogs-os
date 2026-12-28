import { cn } from "@/lib/utils";

// OGS-364 — số đo của mockup My Task Studio (CSS dán trong 4 bình luận của OGS-364), chỉ dùng ở màn Công việc V3 (máy tính + điện thoại — OGS-351). Viết thành
// class Tailwind có phạm vi từng phần tử — KHÔNG đưa vào CSS toàn cục (selector button / h1 / p / body của mockup sẽ đè màn khác).
// Biến mockup: --bg #f4f6f1 · --ink #17241c · --muted #657168 · --line #e3e9e1 · --green #23623d · --dark #163524 · --soft #e8f1e8 ·
// --red #b94643 · --amber #a46b16 · --purple #7652b5 · --r 15px · --shadow 0 3px 14px #1b39200b. Chữ gốc 15px / 1.45.

/** Chữ gốc của màn (body mockup). */
export const MT_TEXT = "text-[15px] leading-[1.45] text-[#17241c]";

/** button:focus-visible của mockup. */
export const MT_FOCUS = "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#80b499]";

/** .panel */
export const MT_PANEL = "rounded-[15px] border border-[#e3e9e1] bg-white shadow-[0_3px_14px_#1b39200b]";

/** button (mặc định của mockup): nền trắng, viền --line, bo 9px, 9px 13px. */
export const MT_BUTTON = cn(
  "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[9px] border border-[#e3e9e1] bg-white px-[13px] py-[9px] text-[15px] text-[#17241c] transition-colors hover:border-[#a6b9a7] disabled:cursor-default disabled:opacity-60 disabled:hover:border-[#e3e9e1]",
  MT_FOCUS,
);

/** button.active (vd nút Bộ lọc đang có lọc). */
export const MT_BUTTON_ACTIVE = "border-[#a7c1ad] bg-[#e8f1e8] font-bold text-[#23623d] hover:border-[#a7c1ad]";

/** button.primary */
export const MT_BUTTON_PRIMARY = cn(
  "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[9px] border border-[#23623d] bg-[#23623d] px-[13px] py-[9px] text-[15px] font-bold text-white transition-colors hover:border-[#163524] hover:bg-[#163524]",
  MT_FOCUS,
);

/** .seg — nhóm nút chọn 1 (Ngày / Tuần / Tháng, phạm vi, Danh sách / Lịch / Kanban). */
export const MT_SEG = "flex max-w-full shrink-0 gap-[3px] rounded-[10px] bg-[#eef1ed] p-[3px]";

/** .seg button (+ .active: nền trắng, chữ xanh, đậm — button.active của mockup). */
export function mtSegButton(selected: boolean): string {
  return cn(
    "inline-flex items-center whitespace-nowrap rounded-[8px] border-0 px-[10px] py-[7px] text-[14px] leading-[1.45] transition-colors disabled:cursor-not-allowed disabled:opacity-60",
    MT_FOCUS,
    selected ? "bg-white font-bold text-[#23623d] shadow-[0_1px_5px_#17241c13]" : "bg-transparent text-[#657168] hover:text-[#17241c]",
  );
}

/** .gavatar — chữ tắt đầu nhóm (bảng: 23px, ngoài bảng 27px). */
export const MT_GAVATAR = "grid shrink-0 place-items-center rounded-[8px] bg-[#e0ebdf] text-[12px] font-normal text-[#23623d]";
