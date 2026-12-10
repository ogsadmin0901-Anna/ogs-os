"use client";

import type { MouseEvent, ReactNode } from "react";
import { useOpenUserCard } from "@/components/users/user-card/user-card-provider";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

export interface UserCardTriggerProps {
  /** null / undefined (chưa giao, người đã xoá…) → hiện children như cũ, không bấm được. */
  userId: string | null | undefined;
  /** Tên để đọc màn hình: "Xem hồ sơ {name}". */
  name?: string | null;
  className?: string;
  children: ReactNode;
}

/**
 * Bọc avatar / tên người dùng thành nút mở thẻ hồ sơ. KHÔNG đặt bên trong <button> / <a> khác (HTML không cho lồng):
 * ở hàng bấm được, tách avatar ra làm nút riêng cạnh nút của hàng, hoặc dùng `useOpenUserCard()` trực tiếp.
 * Click không lan ra ngoài (không mở panel / chọn hàng phía sau).
 */
export function UserCardTrigger({ userId, name, className, children }: UserCardTriggerProps) {
  const t = useTranslations("components.users.userCard.userCardTrigger");
  const open = useOpenUserCard();
  if (!userId || !open) return <span className={className}>{children}</span>;
  const onClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    open(userId, e.currentTarget);
  };
  return (
    <button
      type="button"
      onClick={onClick}
      aria-haspopup="dialog"
      aria-label={name ? t("xemHoSo", { name }) : t("xemHoSo2")}
      className={cn(
        "inline-flex min-w-0 cursor-pointer items-center rounded-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:ring-offset-1",
        className,
      )}
    >
      {children}
    </button>
  );
}
