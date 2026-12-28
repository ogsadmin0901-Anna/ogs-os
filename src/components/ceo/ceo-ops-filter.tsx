"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { CONTRACT_STATUSES, CONTRACT_STATUS_CODE, type ContractStatus } from "@/lib/finance/finance-catalog";
import { opsHref, type OpsCard } from "@/lib/ceo/ceo-ops-model";

// Bộ lọc Trạng thái HĐ của 5 thẻ tab Dòng tiền & Công nợ (OGS-190; 8 trạng thái của finance-catalog.ts, đúng thứ tự Mockup V6.3). OGS-340:
// ô Năm / Tháng riêng (OGS-240) đã bỏ — kỳ theo bộ chọn kỳ CHUNG trên đầu trang (?ky=). Giá trị nằm trên URL (&status=) → Quay lại / mở lại
// link giữ bộ lọc; đang mở danh sách của 1 thẻ thì đổi bộ lọc vẫn giữ thẻ. Bộ lọc chỉ áp cho 5 thẻ (+ danh sách) và biểu đồ Ngân sách
// (cùng nguồn 2 thẻ Ngân sách / Đã chi) — 6 KPI, công nợ, Top 5 không lọc theo trạng thái HĐ.

const ALL = "all";

export function CeoOpsFilter({ ky, status, card }: { ky: string | null; status: ContractStatus | null; card: OpsCard | null }) {
  const t = useTranslations("components.ceo.ops.filter");
  const tStatus = useTranslations("common.finContractStatus");
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  // OGS-361: bộ lọc nằm ở phần dưới của tab → đổi lọc không cuộn về đầu trang.
  const go = (next: ContractStatus | null) => startTransition(() => router.push(opsHref({ ky, status: next, card }), { scroll: false }));
  const statuses = [{ value: ALL, label: t("moiTrangThai") }, ...CONTRACT_STATUSES.map((s) => ({ value: s, label: tStatus(CONTRACT_STATUS_CODE[s]) }))];

  return (
    <div
      className="flex flex-wrap items-end gap-3 rounded-[16px] border border-[#dce5dc] bg-white p-4 shadow-[0_4px_18px_#203e3010] max-[700px]:p-[13px]"
      aria-busy={pending}
      data-ceo-ops-filter
    >
      <div className="flex w-full min-w-0 flex-col gap-1 text-[12px] font-medium text-os-muted sm:w-[260px]">
        <span>{t("trangThaiHd")}</span>
        <CustomSelect
          size="sm"
          aria-label={t("trangThaiHd")}
          value={status ?? ALL}
          options={statuses}
          onChange={(v) => go(v === ALL ? null : (v as ContractStatus))}
        />
      </div>
      {status && (
        <button type="button" onClick={() => go(null)} className="h-8 rounded-md px-2.5 text-[12px] font-medium text-os-muted hover:bg-os-soft">
          {t("xoaLoc")}
        </button>
      )}
      <span className="h-8 text-[12px] leading-8 text-os-muted">{t("phamVi")}</span>
      {pending && <span className="h-8 text-[12px] leading-8 text-os-muted">{t("dangTai")}</span>}
    </div>
  );
}
