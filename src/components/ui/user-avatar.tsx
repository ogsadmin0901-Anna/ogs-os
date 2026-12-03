"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import { getInitials } from "@/lib/initials";
import { cn } from "@/lib/utils";

/** Vòng initials mặc định (khi nơi gọi không truyền class riêng). */
const DEFAULT_CLASS = "h-8 w-8 rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 text-[11px] font-bold text-white";

export interface UserAvatarProps {
  name?: string | null;
  /** URL ảnh đại diện (R2). Không có / tải lỗi → vòng initials như cũ. */
  avatarUrl?: string | null;
  /**
   * Class của vòng initials HIỆN CÓ ở nơi gọi (kích thước, bo góc, màu nền, cỡ chữ) — đổi sang UserAvatar chỉ cần chuyển
   * nguyên className sang đây. Ảnh kế thừa bo góc (rounded-[inherit]) nên vuông / tròn đều đúng.
   */
  className?: string;
  style?: CSSProperties;
  /** Chữ thay cho getInitials(name) (vd chat dùng 1 ký tự). */
  initials?: string;
  title?: string;
  /** Lớp phủ định vị tuyệt đối (chấm online…) — không bị cắt theo ảnh. */
  children?: ReactNode;
}

/** Avatar người dùng: ảnh nếu có avatarUrl, ngược lại initials trong vòng màu (giữ nguyên style cũ của nơi gọi). */
export function UserAvatar({ name, avatarUrl, className, style, initials, title, children }: UserAvatarProps) {
  // Nhớ URL tải lỗi (ảnh đã bị xoá / mạng chập chờn) → rơi về initials; đổi URL thì thử lại.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = !!avatarUrl && failedUrl !== avatarUrl;

  return (
    <span
      className={cn("relative inline-flex shrink-0 select-none items-center justify-center", className ?? DEFAULT_CLASS)}
      style={style}
      title={title}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element -- ảnh R2 đã nén 512px; domain R2 theo env nên không qua next/image.
        <img
          src={avatarUrl}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setFailedUrl(avatarUrl)}
          className="absolute inset-0 h-full w-full rounded-[inherit] bg-white object-cover"
        />
      ) : (
        (initials ?? getInitials(name))
      )}
      {children}
    </span>
  );
}
