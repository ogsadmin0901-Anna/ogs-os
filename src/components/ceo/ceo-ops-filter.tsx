"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { CONTRACT_STATUSES, CONTRACT_STATUS_CODE, type ContractStatus } from "@/lib/finance/finance-catalog";
import { isAllMonths, monthOptions, opsHref, type OpsCard } from "@/lib/ceo/ceo-ops-model";

// Thanh lọc tab Điều hành (OGS-190): Tháng + Trạng thái HĐ (8 trạng thái của finance-catalog.ts, đúng thứ tự Mockup V6.3 — OGS-240). Mọi
// giá trị nằm trên URL (?month=&status=) → Quay lại / mở lại link giữ bộ lọc. Đang mở danh sách của 1 thẻ thì đổi bộ lọc vẫn giữ thẻ.
// OGS-240: ô Tháng có "Tất cả tháng" đứng đầu (?month=all). Nhãn của ô đã hiện phía trên → dùng ô chọn thường (chỉ hiện giá trị) để chữ
// dài như "Đã nghiệm thu & thanh lý HĐ" vẫn đọc được; điện thoại: mỗi ô rộng hết hàng, không tràn.

const ALL = "all";

export function CeoOpsFilter({ month, status, card, today }: { month: string; status: ContractStatus | null; card: OpsCard | null; today: string }) {
  const t = useTranslations("components.ceo.ops.filter");
  const tStatus = useTranslations("common.finContractStatus");
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const go = (next: { month: string; status: ContractStatus | null }) => startTransition(() => router.push(opsHref({ ...next, card })));
  const months = monthOptions(today, month).map((m) => ({
    value: m,
    label: isAllMonths(m) ? t("tatCaThang") : t("thang", { month: m.slice(5, 7), year: m.slice(0, 4) }),
  }));
  const statuses = [{ value: ALL, label: t("moiTrangThai") }, ...CONTRACT_STATUSES.map((s) => ({ value: s, label: tStatus(CONTRACT_STATUS_CODE[s]) }))];

  return (
    <div className="flex flex-wrap items-end gap-3 rounded-xl border border-os-line bg-os-surface p-3" aria-busy={pending} data-ceo-ops-filter>
      <div className="flex w-full min-w-0 flex-col gap-1 text-[12px] font-medium text-os-muted sm:w-[200px]">
        <span>{t("thangLabel")}</span>
        <CustomSelect size="sm" aria-label={t("thangLabel")} value={month} options={months} onChange={(v) => go({ month: v, status })} />
      </div>
      <div className="flex w-full min-w-0 flex-col gap-1 text-[12px] font-medium text-os-muted sm:w-[260px]">
        <span>{t("trangThaiHd")}</span>
        <CustomSelect
          size="sm"
          aria-label={t("trangThaiHd")}
          value={status ?? ALL}
          options={statuses}
          onChange={(v) => go({ month, status: v === ALL ? null : (v as ContractStatus) })}
        />
      </div>
      {status && (
        <button type="button" onClick={() => go({ month, status: null })} className="h-8 rounded-md px-2.5 text-[12px] font-medium text-os-muted hover:bg-os-soft">
          {t("xoaLoc")}
        </button>
      )}
      {pending && <span className="h-8 text-[12px] leading-8 text-os-muted">{t("dangTai")}</span>}
    </div>
  );
}
