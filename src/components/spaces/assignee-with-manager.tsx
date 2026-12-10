"use client";

import type { ReactNode } from "react";
import { UserAvatar } from "@/components/ui/user-avatar";
import { assigneePairTitle, managerBadge, shortPersonName, type ManagerBadgeFacts } from "@/lib/assignee-manager-badge";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

/** Tooltip cặp người làm + người phụ trách theo ngôn ngữ người xem (OGS-73). */
export function useAssigneePairTitle(): (facts: ManagerBadgeFacts) => string | undefined {
  const tl = useTranslations("common.assigneePair");
  return (facts) => assigneePairTitle(facts, (a, m) => tl("title", { assignee: a, manager: m }));
}

// Avatar PIC (children — giữ nguyên nút / thẻ hồ sơ của nơi gọi) + avatar nhỏ "Người phụ trách" chồng góc dưới-phải (≈55%, viền trắng)
// và tên ngắn xám bên cạnh khi đủ chỗ. Chỉ vẽ khi PIC là bot hoặc người phụ trách khác PIC (src/lib/assignee-manager-badge.ts);
// không thì trả nguyên children. Đặt BÊN TRONG nút của PIC để bấm vẫn như cũ; tooltip: dùng assigneePairTitle cho title của nút.

/** Tỉ lệ avatar người phụ trách so với avatar PIC. */
const MINI_RATIO = 0.55;
/** Phần avatar nhỏ lòi ra ngoài góc avatar PIC (so với cỡ avatar nhỏ). */
const MINI_OFFSET_RATIO = 0.3;

export interface AssigneeWithManagerProps extends ManagerBadgeFacts {
  /** Cỡ avatar PIC (px) — avatar người phụ trách ≈ 55%. */
  size: number;
  /** Hiện tên ngắn người phụ trách cạnh cặp avatar (ẩn ở màn hẹp — nameClassName). Mặc định có. */
  showName?: boolean;
  /** Class chữ tên ngắn — mặc định chỉ hiện từ màn lg (1024px), không làm dòng cao thêm. */
  nameClassName?: string;
  className?: string;
  /** Avatar PIC hiện có của nơi gọi. */
  children: ReactNode;
}

export function AssigneeWithManager({
  assignee,
  manager,
  assigneeIsBot,
  size,
  showName = true,
  nameClassName,
  className,
  children,
}: AssigneeWithManagerProps) {
  const pairTitle = useAssigneePairTitle();
  const shown = managerBadge({ assignee, manager, assigneeIsBot });
  if (!shown) return <>{children}</>;
  const mini = Math.round(size * MINI_RATIO);
  const offset = -Math.round(mini * MINI_OFFSET_RATIO);
  const shortName = shortPersonName(shown.name);
  return (
    <span
      data-assignee-manager={shown.id}
      title={pairTitle({ assignee, manager, assigneeIsBot })}
      className={cn("inline-flex min-w-0 items-center gap-1.5", !showName && "shrink-0", className)}
    >
      <span className="relative inline-flex shrink-0">
        {children}
        <UserAvatar
          name={shown.name}
          avatarUrl={shown.avatarUrl}
          initials={shortName.charAt(0).toUpperCase() || "?"}
          className="pointer-events-none absolute flex items-center justify-center rounded-full bg-slate-500 font-bold leading-none text-white ring-2 ring-white"
          style={{ width: mini, height: mini, right: offset, bottom: offset, fontSize: Math.max(6, Math.round(mini * 0.5)) }}
        />
      </span>
      {showName && shortName && (
        <span className={cn("hidden max-w-[64px] truncate text-[12px] leading-4 text-slate-500 lg:inline", nameClassName)}>{shortName}</span>
      )}
    </span>
  );
}
