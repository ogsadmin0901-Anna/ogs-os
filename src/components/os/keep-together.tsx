import { Fragment, type ReactNode } from "react";
import { splitKeepTogether } from "@/lib/kpi-fit-model";

/**
 * OGS-442 — dòng phụ dưới số KPI: cụm "số + đơn vị" (vd "1.416.666.667 ₫/tháng", "71,2%") không bị bẻ giữa chừng; câu vẫn xuống dòng
 * ở các khoảng cách chữ khác. Nhận chuỗi; nội dung khác (thẻ React) hiện nguyên.
 */
export function KeepTogether({ children }: { children: ReactNode }) {
  if (typeof children !== "string") return <>{children}</>;
  return (
    <>
      {splitKeepTogether(children).map((seg, i) =>
        seg.keep ? (
          <span key={i} className="whitespace-nowrap">
            {seg.text}
          </span>
        ) : (
          <Fragment key={i}>{seg.text}</Fragment>
        ),
      )}
    </>
  );
}
