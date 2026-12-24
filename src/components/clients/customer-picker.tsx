"use client";

import { useRouter } from "next/navigation";
import { useId, useTransition } from "react";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { markClientsMove } from "@/components/clients/clients-nav";
import { clientsTabHref, type ClientsTab } from "@/lib/crm/clients-screen-model";

/** Giá trị của dòng "Tất cả khách hàng (n)". */
const ALL = "";

/**
 * Ô chọn "Khách hàng" dùng chung cho tab Tổng quan · Thông tin & Đầu mối · Danh mục việc (OGS-247): dòng đầu "Tất cả khách hàng (n)" (trừ tab
 * Thông tin & Đầu mối), rồi "Tên khách · Mã CUS". Chỉ gồm khách trong phạm vi vai (máy chủ đã lọc). Đổi → URL ?customer= (giữ khi đổi tab).
 */
export function CustomerPicker({
  spaceId,
  tab,
  customers,
  value,
  allowAll = true,
}: {
  spaceId: string;
  tab: ClientsTab;
  customers: readonly { id: string; name: string; code: string | null }[];
  value: string | null;
  allowAll?: boolean;
}) {
  const t = useTranslations("components.clients.screen");
  const router = useRouter();
  const [pending, start] = useTransition();
  const id = useId();
  const options = [
    ...(allowAll ? [{ value: ALL, label: t("tatCaKhachHang", { n: customers.length }) }] : []),
    ...customers.map((c) => ({ value: c.id, label: c.code ? `${c.name} · ${c.code}` : c.name, keywords: c.code ?? undefined })),
  ];
  return (
    <div className="w-full max-w-[420px]" aria-busy={pending}>
      <label htmlFor={id} className="mb-1 block text-[12px] font-medium text-os-muted">
        {t("khachHang")}
      </label>
      <CustomSelect
        id={id}
        size="sm"
        value={value ?? ALL}
        options={options}
        alwaysSearchable
        onChange={(next) => {
          if (next === (value ?? ALL)) return;
          markClientsMove();
          start(() => router.push(clientsTabHref(spaceId, tab, next || null)));
        }}
      />
    </div>
  );
}
