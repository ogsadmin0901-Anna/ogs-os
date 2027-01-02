"use client";

import type { HTMLAttributes, ReactNode } from "react";
import { useKpiFitFixed } from "@/components/os/use-kpi-fit";

/**
 * OGS-442 — khung nhóm thẻ KPI giữ số cột: co chữ các ô số `data-kpi-fit` bên trong cho số dài nhất vừa ô (use-kpi-fit.ts, mục B).
 * Dùng khi khung nằm trong file máy chủ (không gọi được hook); file "use client" gọi thẳng useKpiFitFixed.
 */
export function KpiFitGroup({
  as: Tag = "div",
  style,
  children,
  ...rest
}: { as?: "div" | "section"; children: ReactNode } & HTMLAttributes<HTMLElement>) {
  const fit = useKpiFitFixed<HTMLElement>();
  return (
    <Tag ref={fit.ref as never} style={{ ...style, ...fit.style }} {...rest}>
      {children}
    </Tag>
  );
}
