"use client";

import { createContext, useCallback, useContext, type MouseEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRoadmapPanel } from "@/components/roadmap/roadmap-panel-host";

// Bấm tên việc (hoặc "Xem chi tiết epic") ở trang dự án → mở side panel chi tiết bên phải (cùng panel của Backlog / Roadmap, nạp
// theo ĐÚNG space chứa việc — useRoadmapPanel), vẫn đứng ở trang dự án. Đóng panel → tải lại trang (sửa trong panel hiện ngay
// trên dòng). Ctrl / Cmd / Shift / chuột giữa → mở trang việc như link thường.

type OpenItem = (id: string) => void;

const TaskPanelContext = createContext<OpenItem | null>(null);

export function TaskPanelProvider({ children, onClose }: { children: ReactNode; /** Thêm việc cần làm khi đóng panel (ngoài tải lại trang). */ onClose?: () => void }) {
  const router = useRouter();
  const reload = useCallback(() => {
    router.refresh();
    onClose?.();
  }, [router, onClose]);
  const panel = useRoadmapPanel({ onClose: reload });
  const open = panel.openItem;
  const openItem = useCallback((id: string) => void open(id), [open]);
  return (
    <TaskPanelContext.Provider value={openItem}>
      {children}
      {panel.element}
    </TaskPanelContext.Provider>
  );
}

/** Mở side panel của 1 việc / nhóm việc (null khi không có TaskPanelProvider bao ngoài). */
export function useOpenItem(): OpenItem | null {
  return useContext(TaskPanelContext);
}

const opensNewPage = (e: MouseEvent<HTMLAnchorElement>) => e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;

/** Tên việc: link thật tới trang việc; bấm thường (có TaskPanelProvider bao ngoài) → mở side panel. */
export function TaskTitleLink({ taskId, href, className, children }: { taskId: string; href: string; className?: string; children: ReactNode }) {
  const openItem = useOpenItem();
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!openItem || e.defaultPrevented || opensNewPage(e)) return;
    e.preventDefault();
    openItem(taskId);
  };
  return (
    <Link href={href} onClick={onClick} aria-haspopup={openItem ? "dialog" : undefined} className={className}>
      {children}
    </Link>
  );
}
