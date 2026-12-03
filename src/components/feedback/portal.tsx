"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Render vào document.body. Bắt buộc cho ngăn / popup `fixed` trong trang space: layout space có
 * `animate-fade-in` (transform) → `fixed` bên trong bị neo theo khối đó thay vì màn hình.
 */
export function Portal({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted ? createPortal(children, document.body) : null;
}
