"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { OverflowMenu } from "@/components/os/overflow-menu";
import { ClientDeleteFlow, type ClientDeleteTarget } from "@/components/clients/client-delete-flow";
import { clientsTabHref } from "@/lib/crm/clients-screen-model";

// OGS-322 — nút ⋯ của trang Nhãn hàng: "Xoá nhãn" (đỏ, cuối menu). Trang chỉ dựng nút khi người xem là CEO V6.3 (canDeleteClients); máy chủ
// kiểm lại khi xoá. Xoá xong → về tab Tổng quan của khách (hồ sơ khách). Nhãn có dữ liệu liên quan → hộp báo số lượng + nút Ẩn nhãn.

export function BrandDeleteMenu({
  spaceId,
  brand,
  customer,
}: {
  spaceId: string;
  brand: { id: string; name: string };
  customer: { id: string; name: string; code: string | null };
}) {
  const t = useTranslations("components.clients.deleteFlow");
  const router = useRouter();
  const [target, setTarget] = useState<ClientDeleteTarget | null>(null);
  return (
    <>
      <OverflowMenu
        label={t("thaoTacNhan")}
        items={[
          {
            key: "delete",
            label: t("xoaNhan"),
            icon: <Trash2 size={15} />,
            danger: true,
            onSelect: () =>
              setTarget({ kind: "brand", id: brand.id, name: brand.name, customerId: customer.id, customerName: customer.name, customerCode: customer.code }),
          },
        ]}
      />
      <ClientDeleteFlow
        target={target}
        onClose={() => setTarget(null)}
        onDeleted={() => {
          setTarget(null);
          router.push(clientsTabHref(spaceId, "overview", customer.id));
          router.refresh();
        }}
        onChanged={() => router.refresh()}
      />
    </>
  );
}
