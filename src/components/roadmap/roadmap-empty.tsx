"use client";

import { FOCUS_RING } from "@/components/roadmap/roadmap-ui";
import { NO_PRODUCT_KEY, type RoadmapData } from "@/lib/product-roadmap-types";
import { cn } from "@/lib/utils";

// Trạng thái trống dùng chung của 2 kiểu xem Roadmap: chưa có epic / mọi epic khớp đã xong / không có epic khớp bộ lọc.

interface RoadmapEmptyProps {
  data: Pick<RoadmapData, "product" | "productKey" | "epics">;
  /** Số epic khớp bộ lọc đang hiện / epic đã xong đang ẩn. */
  shown: number;
  hiddenDone: number;
  onShowDone: () => void;
  onClearFilters: () => void;
}

function Box({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-[220px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white px-4 text-center text-[13px] text-slate-600">
      {children}
    </div>
  );
}

const LINK = cn("rounded-md px-2 py-1 text-[12px] font-medium text-blue-700 hover:bg-blue-50", FOCUS_RING);

export function RoadmapEmpty({ data, shown, hiddenDone, onShowDone, onClearFilters }: RoadmapEmptyProps) {
  if (data.epics.length === 0) {
    const text = data.product
      ? `${data.product.name} chưa có epic nào trong space này.`
      : data.productKey === NO_PRODUCT_KEY
        ? "Không có epic nào chưa gắn sản phẩm."
        : "Space này chưa có epic nào. Tạo epic ở tab Timeline hoặc Backlog, roadmap sẽ tự xếp chúng.";
    return <Box><span>{text}</span></Box>;
  }
  if (hiddenDone > 0 && shown === 0) {
    return (
      <Box>
        <span>Mọi epic khớp bộ lọc đều đã xong.</span>
        <button type="button" onClick={onShowDone} className={LINK}>Hiện việc đã xong</button>
      </Box>
    );
  }
  return (
    <Box>
      <span>Không có epic nào khớp bộ lọc.</span>
      <button type="button" onClick={onClearFilters} className={LINK}>Xoá bộ lọc</button>
    </Box>
  );
}
