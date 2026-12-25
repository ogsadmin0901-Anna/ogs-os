import type { ReactNode } from "react";

// Khung xếp thanh lọc trên điện thoại (OGS-261). Dưới 640px (dưới mốc sm) thanh lọc là lưới 2 cột cố định để máy nào cũng xếp giống
// nhau, không tự xuống hàng theo bề ngang:
//   Hàng 1: ô tìm, rộng hết khung (`full`).
//   Tiếp: các ô chọn, 2 ô một hàng (`cell` / MobileFilterCell) — số ô lẻ thì ô cuối vẫn rộng 1/2, nửa kia trống.
//   Tiếp: khoảng ngày Từ / Đến, 2 ô một hàng, nhãn nằm trên ô (`full` + `dates` + `dateCell` + `dateInput`).
//   Hàng cuối: Xóa lọc bên trái, chip phụ + nút Thêm bên phải (`actions` + `end`).
// Trang không có ô nào của một hàng thì hàng đó tự mất (lưới tự xếp). Mọi lớp ở đây chỉ có hiệu lực dưới sm (tiền tố max-sm:), khung bọc
// thêm vào thì từ sm là `display: contents` → máy tính / máy tính bảng giữ đúng lớp và cách xếp cũ của từng trang.
// Trang khác muốn dùng: thêm `grid` vào khung thanh lọc rồi gắn lớp cho từng ô theo thứ tự trên.

export const MOBILE_FILTER = {
  /** Thêm vào khung thanh lọc (giữ nguyên lớp cũ của khung): dưới sm thành lưới 2 cột. */
  grid: "max-sm:grid max-sm:grid-cols-2 max-sm:items-start max-sm:gap-2",
  /** Ô chiếm cả hàng (ô tìm, khoảng ngày, hàng chọn người…). */
  full: "max-sm:col-span-2 max-sm:w-full max-sm:min-w-0 max-sm:max-w-none",
  /** Khung bọc 1 ô chọn: dưới sm là ô rộng 1/2 hàng, nút chọn giãn hết ô (nhãn trái, mũi tên phải); từ sm biến mất. */
  cell:
    "max-sm:flex max-sm:min-w-0 sm:contents max-sm:[&>button]:w-full max-sm:[&>button]:min-w-0 max-sm:[&>button]:max-w-none max-sm:[&>button]:justify-between max-sm:[&>button>span:first-child]:flex-1 max-sm:[&>button>span:first-child]:text-left",
  /** Khung chứa 2 ô ngày (đặt trong khung `full`): dưới sm 2 ô bằng nhau. */
  dates: "max-sm:grid max-sm:grid-cols-2 max-sm:gap-2",
  /** 1 ô ngày: nhãn trên, ô dưới; từ sm biến mất (nhãn + ô đứng như cũ). */
  dateCell: "max-sm:flex max-sm:min-w-0 max-sm:flex-col max-sm:gap-1 sm:contents",
  /** Ô ngày co theo khung — kể cả Safari iPhone (globals.css .os-filter-date). */
  dateInput: "os-filter-date max-sm:w-full",
  /** Khung bọc hàng nút cuối: dưới sm luôn bắt đầu hàng mới, rộng cả hàng; từ sm biến mất. Xóa lọc đặt đầu tiên (bên trái). */
  actions: "max-sm:col-span-2 max-sm:flex max-sm:min-w-0 max-sm:items-center max-sm:gap-2 sm:contents",
  /** Nhóm bên phải của hàng nút (chip phụ rồi nút Thêm). */
  end: "max-sm:ml-auto max-sm:flex max-sm:items-center max-sm:gap-2",
} as const;

/** Bọc 1 ô chọn (CustomSelect variant="filter", MultiSelectFilter…) để thành ô 1/2 hàng trên điện thoại. */
export function MobileFilterCell({ children }: { children: ReactNode }) {
  return <div className={MOBILE_FILTER.cell}>{children}</div>;
}
