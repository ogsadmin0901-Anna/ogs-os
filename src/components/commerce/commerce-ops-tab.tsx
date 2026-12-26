"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { OS_ACTION_CLASS, OsTable, SectionCard, StatusChip, type OsColumn } from "@/components/os/os-ui";
import { useCommerceT } from "@/components/commerce/commerce-locale";
import { CommerceOpsFormDialog } from "@/components/commerce/commerce-ops-form";
import { CommerceOpsDrawer } from "@/components/commerce/commerce-ops-drawer";
import { ApplyTemplateButton } from "@/components/projects/apply-template-dialog";
import { EcommerceFlagChips, MarginCell } from "@/components/commerce/commerce-ops-calc";
import type { CommerceTab } from "@/lib/commerce/commerce-catalog";
import type { CommerceMsgKey } from "@/lib/commerce/commerce-i18n";
import type { OpsRecordRow } from "@/lib/commerce/commerce-ops-types";

// Danh sách hồ sơ của 1 tab Commerce (OGS-80 mục 7): cột chung (tên, khách CUS, dự án PRJ, PIC) + cột riêng (E-com: sàn / shop + cờ đỏ;
// Social: website; Cross-border: thị trường + biên "Ước tính"). Bấm tên → ngăn chi tiết.
// Điện thoại (OGS-293): thẻ gọn chỉ tên + khách + PIC, bấm cả thẻ mở ngăn chi tiết; máy tính giữ bảng như cũ.
// Trống: "Chưa có hồ sơ" + nút tạo (khi có commerce.manage); đang lọc mà rỗng: "Không có kết quả" + Xóa bộ lọc.

const code = (c: string | null | undefined, name: string) => (c ? `${c} · ${name}` : name);

export function CommerceOpsTab({
  tab,
  rows,
  canManage,
  filtered,
  clearFiltersHref,
  customer,
}: {
  tab: CommerceTab;
  rows: OpsRecordRow[];
  canManage: boolean;
  /** Đang lọc mà có hồ sơ ở tab (rỗng → "Không có kết quả"). */
  filtered: boolean;
  clearFiltersHref: string;
  /** Hồ sơ khách (tab Vận hành thương mại — OGS-210): "Áp mẫu quy trình" chọn sẵn khách này. /commerce không truyền. */
  customer?: { id: string };
}) {
  const { t } = useCommerceT();
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = openId ? (rows.find((r) => r.id === openId) ?? null) : null;

  // OGS-131: "Áp mẫu quy trình" cho mọi người xem được Commerce (kể cả nhân viên không có commerce.manage) — chọn khách + dự án
  // khách trong Clients ngay trong hộp.
  const addButton = (
    <span className="inline-flex flex-wrap items-center gap-2">
      <ApplyTemplateButton customer={customer} className={OS_ACTION_CLASS} />
      {canManage && (
        <button type="button" data-commerce-create onClick={() => setCreating(true)} className={OS_ACTION_CLASS}>
          <Plus size={12} aria-hidden /> {t("list.add")}
        </button>
      )}
    </span>
  );

  const common: OsColumn<OpsRecordRow>[] = [
    {
      key: "name",
      header: t("col.name"),
      mobile: "title",
      cell: (r) => (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <button type="button" data-commerce-open={r.id} onClick={() => setOpenId(r.id)} className="text-left font-semibold text-os-ink hover:underline">
            {r.name}
          </button>
          {/* E-com hiện chip "Đã lưu trữ" ở cột Cờ. */}
          {r.archived && r.type !== "ECOMMERCE" && <StatusChip label={t("flag.archived")} tone="gray" />}
        </span>
      ),
    },
    { key: "customer", header: t("col.customer"), cell: (r) => (r.customer ? code(r.customer.code, r.customer.name) : "—") },
    { key: "project", header: t("col.project"), cell: (r) => (r.project ? code(r.project.code, r.project.name) : "—") },
    { key: "pic", header: t("col.pic"), cell: (r) => r.pic?.name ?? "—" },
  ];
  const specific: OsColumn<OpsRecordRow>[] =
    tab === "ecommerce"
      ? [
          { key: "shop", header: t("col.shop"), cell: (r) => (r.type === "ECOMMERCE" ? `${r.details.platform} / ${r.details.shopName}` : "—") },
          { key: "flags", header: t("col.flags"), mobile: "status", cell: (r) => (r.type === "ECOMMERCE" ? <EcommerceFlagChips details={r.details} archived={r.archived} /> : null) },
        ]
      : tab === "social"
        ? [{ key: "website", header: t("col.website"), cell: (r) => (r.type === "SOCIAL_DTC" && r.details.websiteUrl ? <span className="break-all">{r.details.websiteUrl}</span> : "—") }]
        : [
            { key: "market", header: t("col.market"), cell: (r) => (r.type === "CROSS_BORDER" ? r.details.market : "—") },
            { key: "margin", header: t("col.margin"), mobile: "status", cell: (r) => (r.type === "CROSS_BORDER" ? <MarginCell details={r.details} /> : null) },
          ];

  const dialogs = (
    <>
      {creating && <CommerceOpsFormDialog tab={tab} initial={null} onClose={() => setCreating(false)} onSaved={(id) => setOpenId(id)} />}
      {open && <CommerceOpsDrawer row={open} canManage={canManage} onClose={() => setOpenId(null)} />}
    </>
  );

  if (rows.length === 0) {
    return (
      <>
        {filtered ? (
          <ScreenNoResults title={t("list.noResults")} onClear={() => router.push(clearFiltersHref)} />
        ) : (
          <ScreenEmpty title={t("list.emptyTitle")} hint={canManage ? t("list.emptyHint") : t("list.emptyHintView")} action={addButton} />
        )}
        {dialogs}
      </>
    );
  }

  return (
    <>
      <SectionCard title={`${t("list.title")} · ${t(`tab.${tab}` as CommerceMsgKey)}`} subtitle={t("list.count", { count: rows.length })} action={addButton}>
        <div className="hidden md:block">
          <OsTable columns={[...common, ...specific]} rows={rows} rowKey={(r) => r.id} />
        </div>
        <ul aria-label={t("list.title")} className="space-y-2 md:hidden">
          {rows.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                data-commerce-open-mobile={r.id}
                onClick={() => setOpenId(r.id)}
                className="block w-full rounded-xl border border-os-line bg-os-surface p-3 text-left transition-colors active:bg-os-page focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40"
              >
                <span className="flex items-start justify-between gap-2">
                  <span className="min-w-0 break-words text-[15px] font-semibold leading-snug text-os-ink">{r.name}</span>
                  {r.archived && <StatusChip label={t("flag.archived")} tone="gray" />}
                </span>
                <span className="mt-1 block space-y-0.5 text-[13px] text-os-muted">
                  <span className="flex min-w-0 gap-1">
                    <span className="shrink-0">{t("col.customer")}:</span>
                    <span className="min-w-0 break-words text-os-ink">{r.customer ? code(r.customer.code, r.customer.name) : "—"}</span>
                  </span>
                  <span className="flex min-w-0 gap-1">
                    <span className="shrink-0">{t("col.pic")}:</span>
                    <span className="min-w-0 break-words text-os-ink">{r.pic?.name ?? "—"}</span>
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </SectionCard>
      {dialogs}
    </>
  );
}
