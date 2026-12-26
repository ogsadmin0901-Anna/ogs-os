"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Copy, ExternalLink, History, Info } from "lucide-react";
import { ClampText } from "@/components/ui/clamp-text";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SectionCard, StatusChip, type StatusTone } from "@/components/os/os-ui";
import { cn } from "@/lib/utils";
import type { OverflowMenuItem } from "@/components/os/overflow-menu";
import {
  approveHubMarketUpdate,
  deleteHubCompanyInfo,
  deleteHubMarketUpdate,
  deleteHubTemplate,
  deleteHubTraining,
} from "@/actions/company-hub";
import {
  TEMPLATE_STATUSES,
  googleCopyUrl,
  hasHubFilters,
  hubChipLabelKey,
  hubDetailHref,
  safeHref,
  onboardingPack,
  pendingFirst,
  primaryLinkUrl,
  type HubFilters,
  type HubGroupCounts,
  type HubTab,
} from "@/lib/company-hub/hub-model";
import type { HubFormOptions, InfoRow, MarketRow, TemplateRow, TrainingRow } from "@/lib/company-hub/hub-store";
import { CompanyInfoForm, MarketUpdateForm, TemplateForm, TrainingForm } from "@/components/company-hub/hub-forms";
import {
  HubCompactItem,
  HubEmptyRow,
  HubFactsDialog,
  HubFilterBar,
  HubList,
  HubRowMenu,
  LinkWarning,
  MINI_CHIP,
  OpenButton,
  SharingChip,
  useHubAction,
  useHubT,
  type HubColumn,
  type HubCompactCard,
  type HubExtraSelect,
} from "@/components/company-hub/hub-ui";

// 4 tab của /company-hub (OGS-34, OGS-99). Dữ liệu đến từ máy chủ ĐÃ lọc theo quyền + mức chia sẻ + từ khoá + bộ lọc + chip (OGS-207 —
// mọi bộ lọc nằm trên đường dẫn, máy chủ lọc và đếm số trên chip; ở đây KHÔNG lọc thêm để số dòng luôn = số trên chip).
// OGS-252: mỗi tab đúng 1 bảng (hàng tiêu đề dính trên khi cuộn, mỗi tài liệu 1 hàng, không chia khối theo nhóm); Nhóm là 1 cột nhãn nhỏ
// (Market: theo Chuyên mục). Thao tác: nút "Mở" nhỏ + menu "⋯" (Sửa nếu canManage, Xoá đỏ cuối có xác nhận nếu canDelete — action kiểm
// lại); Market chỉ có "⋯". Bấm dòng → trang chi tiết /company-hub/<tab>/<id>. Bảng rỗng → 1 dòng "Chưa có tài liệu".
// OGS-273: trên điện thoại mỗi tài liệu là 1 thẻ gọn 1 dòng (icon loại link · tên · chip nhỏ · "⋯"), bấm thẻ = Mở (link nguồn ở tab mới,
// không có link → trang chi tiết); Nhóm / Loại / Người / Ngày / Phiên bản / Nguồn… chuyển vào "⋯" → "Xem chi tiết". Chip trên thẻ: Nội bộ
// (Templates thêm trạng thái); Market chỉ Chờ duyệt (cam) / Đã duyệt (xanh), Chờ duyệt lên đầu. Thanh lọc điện thoại: ô tìm + nút Lọc
// (bảng trượt) + hàng chip nhóm; nút Thêm thành nút + nổi. Gói onboarding: mỗi mục 1 dòng có số thứ tự, bấm cả dòng = Mở.

interface TabProps<T> {
  rows: T[];
  filters: HubFilters;
  /** Số trên chip nhóm (máy chủ đếm theo quyền + bộ lọc, không tính chip đang chọn). */
  counts: HubGroupCounts;
  /** Thêm / Sửa / Duyệt (companyHub.manage). */
  canManage: boolean;
  /** Xoá (companyHub.delete — chỉ CEO và People, OGS-252). */
  canDelete: boolean;
  canViewCore: boolean;
  /** Lựa chọn của form — chỉ có khi canManage. */
  options: HubFormOptions | null;
}

/** Form đang mở: null = đóng; row null = thêm mới. */
type Editing<T> = { row: T | null } | null;

/** Tên (link trang chi tiết) + chip mức chia sẻ (nhãn Nội bộ…) + cảnh báo link. */
function NameCell({ name, level, url, href }: { name: string; level: TemplateRow["sharingLevel"]; url?: string | null; href?: string }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
      {href ? (
        <Link href={href} className="font-semibold text-os-ink hover:underline">
          {name}
        </Link>
      ) : (
        <span className="font-semibold text-os-ink">{name}</span>
      )}
      <SharingChip level={level} />
      <LinkWarning url={url} />
    </span>
  );
}

/** Ô "Nhóm": nhãn nhỏ theo chip của tab; tài liệu cũ chưa có nhóm → "—". */
function GroupTag({ tab, value }: { tab: HubTab; value: string | null }) {
  const { t } = useHubT();
  return value ? <StatusChip label={t(hubChipLabelKey(tab, value))} tone="blue" /> : <>{t("common.empty")}</>;
}

const NAME_COL = "min-w-[220px]";
const NOWRAP = "whitespace-nowrap";

function DeleteConfirm({ target, onCancel, onConfirm }: { target: { id: string; name: string } | null; onCancel: () => void; onConfirm: (id: string) => Promise<unknown> }) {
  const { t } = useHubT();
  const { run, busy } = useHubAction();
  return (
    <ConfirmDialog
      open={!!target}
      title={t("common.deleteTitle", { name: target?.name ?? "" })}
      description={t("common.deleteBody")}
      confirmLabel={t("common.delete")}
      cancelLabel={t("common.cancel")}
      busyLabel={t("common.deleting")}
      variant="danger"
      busy={busy}
      onCancel={onCancel}
      onConfirm={async () => {
        if (!target) return;
        const ok = await run(async () => {
          await onConfirm(target.id);
          return true;
        }, () => ({ text: t("common.deleted") }));
        if (ok) onCancel();
      }}
    />
  );
}

/** Thanh lọc + 1 bảng của 1 tab (OGS-252). */
function TabTable<T>({
  tab,
  filters,
  counts,
  rows,
  placeholder,
  onAdd,
  extra,
  extraSelects,
  columns,
  detailHref,
  actions,
  rowMenu,
  card,
  compactOrder,
}: {
  tab: HubTab;
  filters: HubFilters;
  counts: HubGroupCounts;
  rows: readonly T[];
  placeholder: string;
  /** Có quyền Thêm (companyHub.manage) → nút Thêm (máy tính) / nút + nổi (điện thoại). */
  onAdd?: () => void;
  extra?: ReactNode;
  extraSelects?: readonly HubExtraSelect[];
  columns: readonly HubColumn<T>[];
  detailHref: (row: T) => string;
  actions?: (row: T) => ReactNode;
  rowMenu?: (row: T) => ReactNode;
  /** Thẻ gọn điện thoại; `viewDetails` = mục "Xem chi tiết" để đặt vào menu "⋯" của thẻ. */
  card: (row: T, viewDetails: OverflowMenuItem) => HubCompactCard;
  /** Thứ tự riêng của thẻ gọn điện thoại. */
  compactOrder?: (rows: readonly T[]) => readonly T[];
}) {
  const router = useRouter();
  const { t } = useHubT();
  const [peek, setPeek] = useState<{ row: T; name: string } | null>(null);
  const titleCol = columns.find((c) => c.mobile === "title") ?? columns[0];
  const compactCard = (row: T) => {
    const c: HubCompactCard = card(row, { key: "details", label: t("list.viewDetails"), icon: <Info size={15} />, onSelect: () => setPeek({ row, name: c.name }) });
    return c;
  };
  return (
    <>
      <HubFilterBar
        tab={tab}
        filters={filters}
        counts={counts}
        shown={rows.length}
        placeholder={placeholder}
        onAdd={onAdd}
        extra={extra}
        extraSelects={extraSelects}
      />
      <HubList
        sticky
        columns={columns}
        rows={rows}
        rowKey={(r) => (r as { id: string }).id}
        onRowClick={(r) => router.push(detailHref(r))}
        actions={actions}
        rowMenu={rowMenu}
        empty={<HubEmptyRow tab={tab} filters={filters} />}
        compactCard={compactCard}
        compactOrder={compactOrder}
        fabSpace={!!onAdd}
      />
      {peek && (
        <HubFactsDialog
          title={peek.name}
          detailHref={detailHref(peek.row)}
          facts={columns.filter((c) => c !== titleCol).map((c) => ({ key: c.key, label: c.header, value: c.cell(peek.row) }))}
          onClose={() => setPeek(null)}
        />
      )}
    </>
  );
}

// ---------- Company Info ----------

export function InfoTab({ rows, filters, counts, canManage, canDelete, canViewCore, options }: TabProps<InfoRow>) {
  const { t, date } = useHubT();
  const [editing, setEditing] = useState<Editing<InfoRow>>(null);
  const [deleting, setDeleting] = useState<InfoRow | null>(null);
  const add = canManage ? () => setEditing({ row: null }) : undefined;
  const detailHref = (r: InfoRow) => hubDetailHref("info", r.id);
  const columns: HubColumn<InfoRow>[] = [
    { key: "name", header: t("info.name"), mobile: "title", className: NAME_COL, cell: (r) => <NameCell name={r.name} level={r.sharingLevel} url={primaryLinkUrl(r.links)} href={detailHref(r)} /> },
    { key: "group", header: t("list.group"), className: NOWRAP, cell: (r) => <GroupTag tab="info" value={r.groupKey} /> },
    { key: "kind", header: t("list.kind"), className: NOWRAP, cell: (r) => t(`infoKind.${r.kind}`) },
    { key: "owner", header: t("common.owner"), className: NOWRAP, cell: (r) => r.owner?.name ?? t("common.empty") },
    { key: "updated", header: t("common.updatedAt"), className: NOWRAP, cell: (r) => date(r.updatedAt) },
    { key: "version", header: t("common.version"), className: NOWRAP, cell: (r) => r.versionLabel ?? t("common.empty") },
  ];
  return (
    <>
      <TabTable
        tab="info"
        filters={filters}
        counts={counts}
        rows={rows}
        placeholder={t("info.searchPlaceholder")}
        onAdd={add}
        columns={columns}
        detailHref={detailHref}
        actions={(r) => (
          <>
            <OpenButton links={r.links} detailHref={detailHref(r)} />
            <HubRowMenu name={r.name} onEdit={canManage && options ? () => setEditing({ row: r }) : undefined} onDelete={canDelete ? () => setDeleting(r) : undefined} />
          </>
        )}
        card={(r, viewDetails) => ({
          name: r.name,
          url: primaryLinkUrl(r.links),
          detailHref: detailHref(r),
          chips: <SharingChip level={r.sharingLevel} className={MINI_CHIP} />,
          menu: (
            <HubRowMenu
              compact
              name={r.name}
              items={[viewDetails]}
              onEdit={canManage && options ? () => setEditing({ row: r }) : undefined}
              onDelete={canDelete ? () => setDeleting(r) : undefined}
            />
          ),
        })}
      />
      {editing && options && (
        <CompanyInfoForm key={editing.row?.id ?? "new"} open onClose={() => setEditing(null)} row={editing.row} options={options} canViewCore={canViewCore} />
      )}
      <DeleteConfirm target={deleting} onCancel={() => setDeleting(null)} onConfirm={deleteHubCompanyInfo} />
    </>
  );
}

// ---------- Templates & SOP ----------

const TEMPLATE_STATUS_TONE: Record<string, StatusTone> = { DRAFT: "gray", ACTIVE: "green", RETIRED: "red" };

function TemplateStatusChip({ status, className }: { status: TemplateRow["status"]; className?: string }) {
  const { t } = useHubT();
  return <StatusChip label={t(`templateStatus.${status}`)} tone={TEMPLATE_STATUS_TONE[status] ?? "gray"} className={className} />;
}

export function TemplatesTab({ rows, filters, counts, canManage, canDelete, canViewCore, options, serviceGroups }: TabProps<TemplateRow> & { serviceGroups: string[] }) {
  const { t, date } = useHubT();
  const [editing, setEditing] = useState<Editing<TemplateRow>>(null);
  const [deleting, setDeleting] = useState<TemplateRow | null>(null);
  const add = canManage ? () => setEditing({ row: null }) : undefined;
  const groupOptions = [...new Set([...serviceGroups, ...(filters.service ? [filters.service] : [])])].map((g) => ({ value: g, label: g }));
  const detailHref = (r: TemplateRow) => hubDetailHref("templates", r.id);
  const columns: HubColumn<TemplateRow>[] = [
    { key: "name", header: t("templates.name"), mobile: "title", className: NAME_COL, cell: (r) => <NameCell name={r.name} level={r.sharingLevel} url={primaryLinkUrl(r.links)} href={detailHref(r)} /> },
    { key: "status", header: t("templates.status"), mobile: "status", className: NOWRAP, cell: (r) => <TemplateStatusChip status={r.status} /> },
    { key: "kind", header: t("templates.kind"), className: NOWRAP, cell: (r) => t(`templateKind.${r.kind}`) },
    { key: "group", header: t("templates.serviceGroup"), cell: (r) => r.serviceGroup },
    { key: "owner", header: t("common.owner"), className: NOWRAP, cell: (r) => r.owner?.name ?? t("common.empty") },
    { key: "reviewed", header: t("templates.lastReviewedAt"), className: NOWRAP, cell: (r) => date(r.lastReviewedAt) },
    { key: "version", header: t("common.version"), className: NOWRAP, cell: (r) => r.versionLabel ?? t("common.empty") },
  ];
  /** Thao tác riêng của mẫu trong "⋯": Tạo bản sao (link Google) + Lịch sử phiên bản. */
  const templateItems = (r: TemplateRow): OverflowMenuItem[] => {
    const copy = googleCopyUrl(primaryLinkUrl(r.links));
    return [
      { key: "copy", label: t("common.makeCopy"), icon: <Copy size={15} />, href: copy ?? undefined, external: true, hidden: !copy },
      { key: "versions", label: t("list.versions", { count: r.versionCount }), icon: <History size={15} />, href: detailHref(r) },
    ];
  };
  return (
    <>
      <TabTable
        tab="templates"
        filters={filters}
        counts={counts}
        rows={rows}
        placeholder={t("templates.searchPlaceholder")}
        onAdd={add}
        extraSelects={[
          { field: "service", label: t("templates.serviceGroup"), options: groupOptions },
          { field: "status", label: t("templates.status"), options: TEMPLATE_STATUSES.map((s) => ({ value: s, label: t(`templateStatus.${s}`) })) },
        ]}
        columns={columns}
        detailHref={detailHref}
        actions={(r) => (
          <>
            <OpenButton links={r.links} detailHref={detailHref(r)} />
            <HubRowMenu
              name={r.name}
              items={templateItems(r)}
              onEdit={canManage && options ? () => setEditing({ row: r }) : undefined}
              onDelete={canDelete ? () => setDeleting(r) : undefined}
            />
          </>
        )}
        card={(r, viewDetails) => ({
          name: r.name,
          url: primaryLinkUrl(r.links),
          detailHref: detailHref(r),
          chips: (
            <>
              <SharingChip level={r.sharingLevel} className={MINI_CHIP} />
              <TemplateStatusChip status={r.status} className={MINI_CHIP} />
            </>
          ),
          menu: (
            <HubRowMenu
              compact
              name={r.name}
              items={[viewDetails, ...templateItems(r)]}
              onEdit={canManage && options ? () => setEditing({ row: r }) : undefined}
              onDelete={canDelete ? () => setDeleting(r) : undefined}
            />
          ),
        })}
      />
      {editing && options && <TemplateForm key={editing.row?.id ?? "new"} open onClose={() => setEditing(null)} row={editing.row} options={options} canViewCore={canViewCore} />}
      <DeleteConfirm target={deleting} onCancel={() => setDeleting(null)} onConfirm={deleteHubTemplate} />
    </>
  );
}

// ---------- Training & Reference ----------

export function TrainingTab({ rows, filters, counts, canManage, canDelete, canViewCore, options }: TabProps<TrainingRow>) {
  const { t, date } = useHubT();
  const [editing, setEditing] = useState<Editing<TrainingRow>>(null);
  const [deleting, setDeleting] = useState<TrainingRow | null>(null);
  const add = canManage ? () => setEditing({ row: null }) : undefined;
  // Gói onboarding chỉ ở màn mặc định (chưa lọc) — đang lọc thì danh sách chỉ gồm tài liệu khớp, đếm khớp chip.
  const pack = hasHubFilters(filters) ? [] : onboardingPack(rows);
  const readHref = (r: TrainingRow) => hubDetailHref("training", r.id);
  const actions = (r: TrainingRow) => (
    <>
      <OpenButton links={r.links} detailHref={readHref(r)} />
      <HubRowMenu name={r.topic} onEdit={canManage && options ? () => setEditing({ row: r }) : undefined} onDelete={canDelete ? () => setDeleting(r) : undefined} />
    </>
  );
  const columns: HubColumn<TrainingRow>[] = [
    { key: "topic", header: t("training.topic"), mobile: "title", className: NAME_COL, cell: (r) => <NameCell name={r.topic} level={r.sharingLevel} url={primaryLinkUrl(r.links)} href={readHref(r)} /> },
    { key: "group", header: t("list.group"), className: NOWRAP, cell: (r) => <GroupTag tab="training" value={r.groupKey} /> },
    { key: "kind", header: t("list.kind"), mobile: "status", className: NOWRAP, cell: (r) => <StatusChip label={t(`trainingKind.${r.kind}`)} tone={r.kind === "TEST" ? "yellow" : "gray"} /> },
    { key: "by", header: t("common.updatedBy"), className: NOWRAP, cell: (r) => r.updatedBy ?? t("common.empty") },
    { key: "updated", header: t("common.updatedAt"), className: NOWRAP, cell: (r) => date(r.updatedAt) },
  ];
  return (
    <>
      {pack.length > 0 && (
        <SectionCard title={t("training.onboardingTitle")} subtitle={t("training.onboardingSubtitle")} className="mb-3 border-os-accent p-3 md:p-4">
          {/* Điện thoại (OGS-273): mỗi mục 1 dòng — số thứ tự · tên; bấm cả dòng = Mở (link nguồn ở tab mới, không có link → trang chi tiết). */}
          <ol className="space-y-1.5 md:hidden" data-hub-pack-compact="">
            {pack.map((r, i) => (
              <HubCompactItem key={r.id} card={{ name: r.topic, step: i + 1, url: primaryLinkUrl(r.links), detailHref: readHref(r) }} />
            ))}
          </ol>
          <ol className="hidden space-y-1.5 md:block">
            {pack.map((r, i) => (
              <li key={r.id} className="flex flex-col gap-1.5 rounded-lg border border-os-line bg-os-input px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-os-primary text-[11px] font-bold text-white" aria-label={t("training.step", { n: i + 1 })}>
                    {i + 1}
                  </span>
                  <NameCell name={r.topic} level={r.sharingLevel} url={primaryLinkUrl(r.links)} href={readHref(r)} />
                </div>
                <div className="flex shrink-0 items-center gap-1.5">{actions(r)}</div>
              </li>
            ))}
          </ol>
        </SectionCard>
      )}
      <TabTable
        tab="training"
        filters={filters}
        counts={counts}
        rows={rows}
        placeholder={t("training.searchPlaceholder")}
        onAdd={add}
        columns={columns}
        detailHref={readHref}
        actions={actions}
        card={(r, viewDetails) => ({
          name: r.topic,
          url: primaryLinkUrl(r.links),
          detailHref: readHref(r),
          chips: <SharingChip level={r.sharingLevel} className={MINI_CHIP} />,
          menu: (
            <HubRowMenu
              compact
              name={r.topic}
              items={[viewDetails]}
              onEdit={canManage && options ? () => setEditing({ row: r }) : undefined}
              onDelete={canDelete ? () => setDeleting(r) : undefined}
            />
          ),
        })}
      />
      {editing && options && <TrainingForm key={editing.row?.id ?? "new"} open onClose={() => setEditing(null)} row={editing.row} options={options} canViewCore={canViewCore} />}
      <DeleteConfirm target={deleting ? { id: deleting.id, name: deleting.topic } : null} onCancel={() => setDeleting(null)} onConfirm={deleteHubTraining} />
    </>
  );
}

// ---------- Market Update ----------

/** Chữ dài trong ô (OGS-100): máy tính 1 dòng cắt "…", rê chuột thấy đủ; thẻ điện thoại 2 dòng + "Xem thêm". */
function LongText({ value, empty }: { value: string | null; empty: string }) {
  if (!value?.trim()) return <>{empty}</>;
  return (
    <>
      <span title={value} className="hidden truncate md:block">
        {value}
      </span>
      <span className="block md:hidden">
        <ClampText text={value} lines={2} />
      </span>
    </>
  );
}

/** Menu "⋯" của 1 bản tin (OGS-100, OGS-252): Duyệt · Mở nguồn · Sửa · Xoá (đỏ, cuối). Bấm dòng vẫn mở trang chi tiết (OGS-99). */
function MarketRowMenu({
  row,
  canManage,
  canDelete,
  onEdit,
  onDelete,
  extra = [],
  compact,
}: {
  row: MarketRow;
  canManage: boolean;
  canDelete: boolean;
  onEdit: () => void;
  onDelete: () => void;
  /** Mục đứng đầu (thẻ gọn điện thoại: "Xem chi tiết"). */
  extra?: readonly OverflowMenuItem[];
  compact?: boolean;
}) {
  const { t } = useHubT();
  const { run, busy } = useHubAction();
  const href = safeHref(primaryLinkUrl(row.links));
  return (
    <HubRowMenu
      compact={compact}
      name={row.topic}
      items={[
        ...extra,
        {
          key: "approve",
          label: busy ? t("market.approving") : t("market.approve"),
          icon: <Check size={15} />,
          disabled: busy,
          hidden: !canManage || row.status !== "PENDING",
          onSelect: () => void run(() => approveHubMarketUpdate(row.id), () => ({ text: t("market.approvedToast") })),
        },
        { key: "open", label: t("common.openSource"), icon: <ExternalLink size={15} />, href: href ?? undefined, external: true, hidden: !href },
      ]}
      onEdit={canManage ? onEdit : undefined}
      onDelete={canDelete ? onDelete : undefined}
    />
  );
}

function MarketStatusChip({ status, className }: { status: MarketRow["status"]; className?: string }) {
  const { t } = useHubT();
  return <StatusChip label={t(`marketStatus.${status}`)} tone={status === "APPROVED" ? "green" : "yellow"} className={className} />;
}

/** Màu cam của "Chờ duyệt" trên thẻ gọn điện thoại + chip "Chờ duyệt n" (OGS-273: Chờ duyệt cam, Đã duyệt xanh). */
const PENDING_ORANGE = "border-orange-200 text-orange-700";

export function MarketTab({ rows, filters, counts, canManage, canDelete, canViewCore }: Omit<TabProps<MarketRow>, "options">) {
  const { t, date } = useHubT();
  const [editing, setEditing] = useState<Editing<MarketRow>>(null);
  const [deleting, setDeleting] = useState<MarketRow | null>(null);
  const add = canManage ? () => setEditing({ row: null }) : undefined;
  const detailHref = (r: MarketRow) => hubDetailHref("market", r.id);
  const pending = rows.filter((r) => r.status === "PENDING").length;
  const columns: HubColumn<MarketRow>[] = [
    { key: "topic", header: t("market.topic"), mobile: "title", className: NAME_COL, cell: (r) => <NameCell name={r.topic} level={r.sharingLevel} url={primaryLinkUrl(r.links)} href={detailHref(r)} /> },
    { key: "group", header: t("list.group"), className: NOWRAP, cell: (r) => <GroupTag tab="market" value={r.category} /> },
    {
      key: "status",
      header: t("market.status"),
      mobile: "status",
      className: NOWRAP,
      cell: (r) => (
        <span title={r.approvedBy ? t("market.approvedBy", { name: r.approvedBy, date: date(r.approvedAt) }) : undefined}>
          <MarketStatusChip status={r.status} />
        </span>
      ),
    },
    { key: "issue", header: t("market.issueDate"), className: NOWRAP, cell: (r) => date(r.issueDate) },
    { key: "source", header: t("market.source"), className: "max-w-[260px]", cell: (r) => <LongText value={r.source} empty={t("common.empty")} /> },
  ];
  return (
    <>
      <TabTable
        tab="market"
        filters={filters}
        counts={counts}
        rows={rows}
        placeholder={t("market.searchPlaceholder")}
        onAdd={add}
        extra={
          canManage && pending > 0 ? (
            <StatusChip label={t("market.pendingCount", { count: pending })} tone="yellow" className={cn("rounded-full font-semibold", PENDING_ORANGE)} />
          ) : undefined
        }
        compactOrder={pendingFirst}
        columns={columns}
        detailHref={detailHref}
        rowMenu={(r) => (
          <MarketRowMenu row={r} canManage={canManage} canDelete={canDelete} onEdit={() => setEditing({ row: r })} onDelete={() => setDeleting(r)} />
        )}
        card={(r, viewDetails) => ({
          name: r.topic,
          url: primaryLinkUrl(r.links),
          detailHref: detailHref(r),
          chips: <MarketStatusChip status={r.status} className={cn(MINI_CHIP, r.status === "PENDING" && PENDING_ORANGE)} />,
          menu: (
            <MarketRowMenu
              compact
              extra={[viewDetails]}
              row={r}
              canManage={canManage}
              canDelete={canDelete}
              onEdit={() => setEditing({ row: r })}
              onDelete={() => setDeleting(r)}
            />
          ),
        })}
      />
      {editing && <MarketUpdateForm key={editing.row?.id ?? "new"} open onClose={() => setEditing(null)} row={editing.row} canViewCore={canViewCore} />}
      <DeleteConfirm target={deleting ? { id: deleting.id, name: deleting.topic } : null} onCancel={() => setDeleting(null)} onConfirm={deleteHubMarketUpdate} />
    </>
  );
}
