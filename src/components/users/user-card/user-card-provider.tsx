"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { UserCardPopover } from "@/components/users/user-card/user-card-popover";

// Một popup hồ sơ dùng chung cho cả app (đặt ở layout dashboard). Nơi hiện người dùng chỉ cần gọi
// `useOpenUserCard()(userId, element)` hoặc bọc bằng <UserCardTrigger>. Đổi trang → popup tự đóng.

type OpenUserCard = (userId: string, anchor: HTMLElement) => void;

const UserCardContext = createContext<OpenUserCard | null>(null);

/** Hàm mở thẻ hồ sơ; null khi nằm ngoài UserCardProvider (vd trang đăng nhập) → nơi gọi hiện như cũ, không bấm được. */
export function useOpenUserCard(): OpenUserCard | null {
  return useContext(UserCardContext);
}

interface OpenState {
  userId: string;
  anchor: HTMLElement;
  pathname: string;
}

export function UserCardProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [state, setState] = useState<OpenState | null>(null);

  // Bấm lại đúng chỗ đang mở → đóng (toggle); chỗ khác → chuyển sang người đó.
  const open = useCallback<OpenUserCard>(
    (userId, anchor) =>
      setState((prev) => (prev && prev.userId === userId && prev.anchor === anchor ? null : { userId, anchor, pathname })),
    [pathname],
  );
  const close = useCallback(() => setState(null), []);
  const visible = state && state.pathname === pathname && state.anchor.isConnected ? state : null;

  return (
    <UserCardContext.Provider value={open}>
      {children}
      {visible && (
        <UserCardPopover key={`${visible.userId}:${visible.pathname}`} userId={visible.userId} anchor={visible.anchor} onClose={close} />
      )}
    </UserCardContext.Provider>
  );
}
