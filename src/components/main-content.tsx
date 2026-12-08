"use client";

import { Suspense } from "react";
import { usePathname } from "next/navigation";
import { Breadcrumb as BreadcrumbInner } from "@/components/breadcrumb";

/** Breadcrumb đọc useSearchParams (?from=, bộ lọc danh sách — OGS-63) → bọc Suspense để trang tĩnh không bị kéo sang render ở client. */
function Breadcrumb() {
  return (
    <Suspense fallback={null}>
      <BreadcrumbInner />
    </Suspense>
  );
}

// Trang bảng rộng (tab Feedback của space): bỏ giới hạn max-w-7xl để bảng nhiều cột bung hết màn hình.
const FULL_WIDTH = /^\/spaces\/[^/]+\/feedback\/?$/;

export function MainContent({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  if (FULL_WIDTH.test(pathname)) {
    return (
      <div className="p-4 md:px-6 md:py-6">
        <Breadcrumb />
        {children}
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-7xl p-4 md:p-8">
      <Breadcrumb />
      {children}
    </div>
  );
}
