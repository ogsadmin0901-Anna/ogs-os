"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { QuickCreateDialog } from "@/components/quick-create/quick-create-button";
import { OS_ACTION_CLASS } from "@/components/os/os-ui";
import type { GrowthSource } from "@/lib/crm/growth-source-model";
import { CLIENTS_MAIN_ACTION_EVENT, type ClientsMainAction } from "@/lib/crm/clients-screen-model";
import { cn } from "@/lib/utils";

/**
 * Nút xanh "+ Tạo việc" của tab Danh mục việc / Vận hành thương mại (OGS-247): mở form Tạo việc (W04) hiện có, chọn sẵn Không gian Khách hàng
 * (space Clients đang mở), khách đang chọn và Nguồn tăng trưởng của tab nguồn đang xem. Máy chủ kiểm quyền tạo như mọi nơi.
 */
export function ClientsCreateTaskButton({
  spaceId,
  customerId,
  source,
  label,
  className,
  id,
  delegate = false,
}: {
  spaceId: string;
  customerId?: string | null;
  source?: GrowthSource | null;
  /** OGS-356: nút chính ở đầu màn Client Studio ("＋ Tạo việc") — chữ / kiểu riêng. */
  label?: string;
  className?: string;
  id?: string;
  /**
   * OGS-360: nút chính đầu màn ở tab Công việc — nhờ thân tab mở form (CLIENTS_MAIN_ACTION_EVENT "createTask") để chọn sẵn nguồn theo chip đang
   * chọn; thân tab không nhận (đang lỗi / chưa tải) → tự mở form như cũ.
   */
  delegate?: boolean;
}) {
  const t = useTranslations("components.clients.tree");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        id={id}
        onClick={() => {
          if (delegate) {
            const ask = new CustomEvent<ClientsMainAction>(CLIENTS_MAIN_ACTION_EVENT, { detail: "createTask", cancelable: true });
            if (!window.dispatchEvent(ask)) return;
          }
          setOpen(true);
        }} className={className ?? cn(OS_ACTION_CLASS, "h-9 px-3 text-[13px]")}>
        {label ?? (
          <>
            <Plus size={14} aria-hidden />
            {t("taoViec")}
          </>
        )}
      </button>
      {open && (
        <QuickCreateDialog
          source="clientStudio"
          onClose={() => setOpen(false)}
          onCreated={(created) => {
            toast.success(t("daTaoViec", { code: created.code }));
            router.refresh();
          }}
          onCreatedBatch={() => router.refresh()}
          prefill={{ area: "CLIENTS", spaceId, customerId: customerId ?? undefined, sourceOfGrowth: source ?? undefined }}
        />
      )}
    </>
  );
}
