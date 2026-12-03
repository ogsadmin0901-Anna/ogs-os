"use client";

import Link from "next/link";
import type { MouseEvent, ReactNode } from "react";

/**
 * Link tới 1 việc con (danh sách "Child work items" của panel). Bấm thường → `onOpen` (mở panel của việc đó) nếu có,
 * không có thì điều hướng tới trang chi tiết. Ctrl/Cmd/Shift + bấm hoặc chuột giữa → để trình duyệt mở tab mới.
 */
export function ChildItemLink({ spaceId, itemId, onOpen, className, title, children }: {
  /** Không có space (vd panel mở ngoài space) → chỉ mở bằng `onOpen`. */
  spaceId?: string;
  itemId: string;
  onOpen?: (id: string) => void;
  className?: string;
  title?: string;
  children: ReactNode;
}) {
  function handleClick(e: MouseEvent<HTMLAnchorElement>) {
    if (!onOpen || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onOpen(itemId);
  }
  if (!spaceId) {
    return <button type="button" onClick={() => onOpen?.(itemId)} className={className} title={title}>{children}</button>;
  }
  return (
    <Link href={`/spaces/${spaceId}/work-items/${itemId}`} onClick={handleClick} className={className} title={title} prefetch={false}>
      {children}
    </Link>
  );
}
