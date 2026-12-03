"use client";

import { usePathname } from "next/navigation";
import { Breadcrumb } from "@/components/breadcrumb";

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
