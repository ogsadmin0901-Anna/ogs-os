"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { CONTRACT_STATUSES, CONTRACT_STATUS_CODE, type ContractStatus } from "@/lib/finance/finance-catalog";
import { isYear, monthOptions, opsHref, periodYear, withYear, yearOptions, type OpsCard } from "@/lib/ceo/ceo-ops-model";

// Thanh lọc tab Điều hành (OGS-190): Năm + Tháng + Trạng thái HĐ (8 trạng thái của finance-catalog.ts, đúng thứ tự Mockup V6.3 — OGS-240).
// Mọi giá trị nằm trên URL (?month=YYYY-MM hoặc ?year=YYYY khi cả năm, &status=) → Quay lại / mở lại link giữ bộ lọc. Đang mở danh sách
// của 1 thẻ thì đổi bộ lọc vẫn giữ thẻ. OGS-240 (Anna sửa 24/12): lọc theo Năm thay cho "Tất cả tháng" — ô Tháng có "Cả năm" đứng đầu rồi
// Tháng 01…12 của năm đang chọn; đổi năm giữ nguyên lựa chọn tháng. Nhãn của ô đã hiện phía trên → dùng ô chọn thường (chỉ hiện giá trị)
// để chữ dài như "Đã nghiệm thu & thanh lý HĐ" vẫn đọc được; điện thoại: ô Năm + ô Tháng chung 1 hàng, ô Trạng thái rộng hết hàng.

const ALL = "all";

export function CeoOpsFilter({ month, status, card, today }: { month: string; status: ContractStatus | null; card: OpsCard | null; today: string }) {
  const t = useTranslations("components.ceo.ops.filter");
  const tStatus = useTranslations("common.finContractStatus");
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const go = (next: { month: string; status: ContractStatus | null }) => startTransition(() => router.push(opsHref({ ...next, card })));
  const year = periodYear(month);
  const years = yearOptions(today, month).map((y) => ({ value: y, label: y }));
  const months = monthOptions(year).map((m) => ({ value: m, label: isYear(m) ? t("caNam") : t("thang", { month: m.slice(5, 7) }) }));
  const statuses = [{ value: ALL, label: t("moiTrangThai") }, ...CONTRACT_STATUSES.map((s) => ({ value: s, label: tStatus(CONTRACT_STATUS_CODE[s]) }))];

  return (
    <div className="flex flex-wrap items-end gap-3 rounded-xl border border-os-line bg-os-surface p-3" aria-busy={pending} data-ceo-ops-filter>
      <div className="flex w-full min-w-0 gap-3 sm:w-auto">
        <div className="flex min-w-0 flex-1 flex-col gap-1 text-[12px] font-medium text-os-muted sm:w-[110px] sm:flex-none">
          <span>{t("namLabel")}</span>
          <CustomSelect size="sm" aria-label={t("namLabel")} value={year} options={years} onChange={(v) => go({ month: withYear(month, v), status })} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1 text-[12px] font-medium text-os-muted sm:w-[140px] sm:flex-none">
          <span>{t("thangLabel")}</span>
          <CustomSelect size="sm" aria-label={t("thangLabel")} value={month} options={months} onChange={(v) => go({ month: v, status })} />
        </div>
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
