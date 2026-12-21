"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ExternalLink, History, Pencil, Trash2 } from "lucide-react";
import { OverflowMenu } from "@/components/os/overflow-menu";
import { ClampText } from "@/components/ui/clamp-text";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SectionCard, StatusChip, type StatusTone } from "@/components/os/os-ui";
import {
  approveHubMarketUpdate,
  deleteHubCompanyInfo,
  deleteHubMarketUpdate,
  deleteHubTemplate,
  deleteHubTraining,
} from "@/actions/company-hub";
import {
  INFO_KINDS,
  TEMPLATE_STATUSES,
  groupByKey,
  groupMarketUpdates,
  filledColumns,
  groupTrainingByRole,
  hasHubFilters,
  hubDetailHref,
  safeHref,
  onboardingPack,
  primaryLinkUrl,
  type HubFilters,
  type HubGroupCounts,
} from "@/lib/company-hub/hub-model";
import type { HubFormOptions, InfoRow, MarketRow, TemplateRow, TrainingRow } from "@/lib/company-hub/hub-store";
import { CompanyInfoForm, MarketUpdateForm, TemplateForm, TrainingForm } from "@/components/company-hub/hub-forms";
import {
  AddButton,
  BTN_DANGER,
  BTN_GHOST,
  FilterSelect,
  HubEmpty,
  HubFilterBar,
  HubList,
  HubNoResults,
  LinkWarning,
  OpenSourceButton,
  SharingChip,
  TemplateCopyButton,
  useHubAction,
  useHubT,
  type HubColumn,
} from "@/components/company-hub/hub-ui";

// 4 tab của /company-hub (OGS-34, OGS-99). Dữ liệu đến từ máy chủ ĐÃ lọc theo quyền + mức chia sẻ + từ khoá + bộ lọc + chip (OGS-207 —
// mọi bộ lọc nằm trên đường dẫn, máy chủ lọc và đếm số trên chip; ở đây KHÔNG lọc thêm để số dòng luôn = số trên chip). Ở đây chỉ nhóm
// để hiển thị và mở form. Bấm dòng → trang chi tiết /company-hub/<tab>/<id>; "Mở nguồn" mở link đầu tiên (ẩn khi không có link). Nút
// Thêm / Sửa / Xoá / Duyệt chỉ khi canManage (action kiểm lại).

interface TabProps<T> {
  rows: T[];
  filters: HubFilters;
  /** Số trên chip nhóm (máy chủ đếm theo quyền + bộ lọc, không tính chip đang chọn). */
  counts: HubGroupCounts;
  /** Tab có ít nhất 1 tài liệu người xem thấy (không lọc) — false → màn "chưa có tài liệu". */
  hasAny: boolean;
  canManage: boolean;
  canViewCore: boolean;
  /** Lựa chọn của form — chỉ có khi canManage. */
  options: HubFormOptions | null;
}

/** Form đang mở: null = đóng; row null = thêm mới. */
type Editing<T> = { row: T | null } | null;

/** Màn "chưa có tài liệu" chỉ khi tab thật sự trống và không có bộ lọc nào trên đường dẫn. */
const isEmptyTab = (hasAny: boolean, filters: HubFilters) => !hasAny && !hasHubFilters(filters);

/** Tên (link trang chi tiết) + chip mức chia sẻ + cảnh báo link. */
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

function RowActions({ onEdit, onDelete, children }: { onEdit?: () => void; onDelete?: () => void; children?: ReactNode }) {
  const { t } = useHubT();
  return (
    <>
      {children}
      {onEdit && (
        <button type="button" onClick={onEdit} className={BTN_GHOST}>
          {t("common.edit")}
        </button>
      )}
      {onDelete && (
        <button type="button" onClick={onDelete} className={BTN_DANGER}>
          {t("common.delete")}
        </button>
      )}
    </>
  );
}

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

// ---------- Company Info ----------

export function InfoTab({ rows, filters, counts, hasAny, canManage, canViewCore, options }: TabProps<InfoRow>) {
  const { t, date } = useHubT();
  const [editing, setEditing] = useState<Editing<InfoRow>>(null);
  const [deleting, setDeleting] = useState<InfoRow | null>(null);
  const router = useRouter();
  const add = canManage ? <AddButton onClick={() => setEditing({ row: null })} /> : undefined;
  const detailHref = (r: InfoRow) => hubDetailHref("info", r.id);
  const columns: HubColumn<InfoRow>[] = [
    { key: "name", header: t("info.name"), mobile: "title", cell: (r) => <NameCell name={r.name} level={r.sharingLevel} url={primaryLinkUrl(r.links)} href={detailHref(r)} /> },
    { key: "owner", header: t("common.owner"), cell: (r) => r.owner?.name ?? t("common.empty") },
    { key: "updated", header: t("common.updatedAt"), cell: (r) => date(r.updatedAt), className: "whitespace-nowrap" },
    { key: "version", header: t("common.version"), cell: (r) => r.versionLabel ?? t("common.empty") },
  ];
  const groups = groupByKey(rows, (r) => r.kind, INFO_KINDS, "OTHER");
  return (
    <>
      {isEmptyTab(hasAny, filters) ? (
        <HubEmpty title={t("info.emptyTitle")} hint={t(canManage ? "info.emptyHintManager" : "info.emptyHint")} action={add} />
      ) : (
        <>
          <HubFilterBar tab="info" filters={filters} counts={counts} shown={rows.length} placeholder={t("info.searchPlaceholder")} action={add} />
          {rows.length === 0 ? (
            <HubNoResults tab="info" />
          ) : (
            groups.map((g) => (
              <SectionCard key={g.key} title={t(`infoKind.${g.key}`)} subtitle={t("common.rows", { shown: g.rows.length, total: g.rows.length })}>
                <HubList
                  columns={columns}
                  rows={g.rows}
                  rowKey={(r) => r.id}
                  onRowClick={(r) => router.push(detailHref(r))}
                  actions={(r) => (
                    <RowActions onEdit={canManage ? () => setEditing({ row: r }) : undefined} onDelete={canManage ? () => setDeleting(r) : undefined}>
                      <OpenSourceButton links={r.links} primary />
                    </RowActions>
                  )}
                />
              </SectionCard>
            ))
          )}
        </>
      )}
      {editing && options && (
        <CompanyInfoForm key={editing.row?.id ?? "new"} open onClose={() => setEditing(null)} row={editing.row} options={options} canViewCore={canViewCore} />
      )}
      <DeleteConfirm target={deleting} onCancel={() => setDeleting(null)} onConfirm={deleteHubCompanyInfo} />
    </>
  );
}

// ---------- Templates & SOP ----------

const TEMPLATE_STATUS_TONE: Record<string, StatusTone> = { DRAFT: "gray", ACTIVE: "green", RETIRED: "red" };

export function TemplatesTab({ rows, filters, counts, hasAny, canManage, canViewCore, options, serviceGroups }: TabProps<TemplateRow> & { serviceGroups: string[] }) {
  const { t, date } = useHubT();
  const router = useRouter();
  const [editing, setEditing] = useState<Editing<TemplateRow>>(null);
  const [deleting, setDeleting] = useState<TemplateRow | null>(null);
  const add = canManage ? <AddButton onClick={() => setEditing({ row: null })} /> : undefined;
  const groupOptions = [...new Set([...serviceGroups, ...(filters.service ? [filters.service] : [])])].map((g) => ({ value: g, label: g }));
  const detailHref = (r: TemplateRow) => hubDetailHref("templates", r.id);
  const columns: HubColumn<TemplateRow>[] = [
    { key: "name", header: t("templates.name"), mobile: "title", cell: (r) => <NameCell name={r.name} level={r.sharingLevel} url={primaryLinkUrl(r.links)} href={detailHref(r)} /> },
    { key: "status", header: t("templates.status"), mobile: "status", cell: (r) => <StatusChip label={t(`templateStatus.${r.status}`)} tone={TEMPLATE_STATUS_TONE[r.status] ?? "gray"} /> },
    { key: "kind", header: t("templates.kind"), cell: (r) => t(`templateKind.${r.kind}`) },
    { key: "group", header: t("templates.serviceGroup"), cell: (r) => r.serviceGroup },
    { key: "owner", header: t("common.owner"), cell: (r) => r.owner?.name ?? t("common.empty") },
    { key: "reviewed", header: t("templates.lastReviewedAt"), cell: (r) => date(r.lastReviewedAt), className: "whitespace-nowrap" },
    { key: "version", header: t("common.version"), cell: (r) => r.versionLabel ?? t("common.empty") },
  ];
  return (
    <>
      {isEmptyTab(hasAny, filters) ? (
        <HubEmpty title={t("templates.emptyTitle")} hint={t(canManage ? "templates.emptyHintManager" : "templates.emptyHint")} action={add} />
      ) : (
        <SectionCard title={t("templates.title")}>
          <HubFilterBar
            tab="templates"
            filters={filters}
            counts={counts}
            shown={rows.length}
            placeholder={t("templates.searchPlaceholder")}
            action={add}
            extraFilters={(go) => (
              <>
                <FilterSelect label={t("templates.serviceGroup")} value={filters.service ?? ""} onChange={(v) => go({ service: v || null })} options={groupOptions} />
                <FilterSelect
                  label={t("templates.status")}
                  value={filters.status ?? ""}
                  onChange={(v) => go({ status: v || null })}
                  options={TEMPLATE_STATUSES.map((s) => ({ value: s, label: t(`templateStatus.${s}`) }))}
                />
              </>
            )}
          />
          {rows.length === 0 ? (
            <HubNoResults tab="templates" />
          ) : (
            <HubList
              columns={columns}
              rows={rows}
              rowKey={(r) => r.id}
              onRowClick={(r) => router.push(detailHref(r))}
              actions={(r) => (
                <RowActions onEdit={canManage ? () => setEditing({ row: r }) : undefined} onDelete={canManage ? () => setDeleting(r) : undefined}>
                  <TemplateCopyButton url={primaryLinkUrl(r.links)} />
                  <OpenSourceButton links={r.links} primary />
                  <Link href={detailHref(r)} className={BTN_GHOST}>
                    <History size={12} aria-hidden /> {t("templates.openVersions")} · {r.versionCount}
                  </Link>
                </RowActions>
              )}
            />
          )}
        </SectionCard>
      )}
      {editing && options && <TemplateForm key={editing.row?.id ?? "new"} open onClose={() => setEditing(null)} row={editing.row} options={options} canViewCore={canViewCore} />}
      <DeleteConfirm target={deleting} onCancel={() => setDeleting(null)} onConfirm={deleteHubTemplate} />
    </>
  );
}

// ---------- Training & Reference ----------

export function TrainingTab({ rows, filters, counts, hasAny, canManage, canViewCore, options }: TabProps<TrainingRow>) {
  const { t, date } = useHubT();
  const [editing, setEditing] = useState<Editing<TrainingRow>>(null);
  const [deleting, setDeleting] = useState<TrainingRow | null>(null);
  const router = useRouter();
  const add = canManage ? <AddButton onClick={() => setEditing({ row: null })} /> : undefined;
  // Gói onboarding chỉ ở màn mặc định (chưa lọc) — đang lọc thì danh sách chỉ gồm tài liệu khớp, đếm khớp chip.
  const pack = hasHubFilters(filters) ? [] : onboardingPack(rows);
  const groups = groupTrainingByRole(rows);
  const readHref = (r: TrainingRow) => hubDetailHref("training", r.id);
  const actions = (r: TrainingRow) => (
    <RowActions onEdit={canManage ? () => setEditing({ row: r }) : undefined} onDelete={canManage ? () => setDeleting({ ...r }) : undefined}>
      <OpenSourceButton links={r.links} />
    </RowActions>
  );
  const columns: HubColumn<TrainingRow>[] = [
    { key: "topic", header: t("training.topic"), mobile: "title", cell: (r) => <NameCell name={r.topic} level={r.sharingLevel} url={primaryLinkUrl(r.links)} href={readHref(r)} /> },
    { key: "kind", header: t("training.kind"), mobile: "status", cell: (r) => <StatusChip label={t(`trainingKind.${r.kind}`)} tone={r.kind === "TEST" ? "yellow" : "blue"} /> },
    { key: "by", header: t("common.updatedBy"), cell: (r) => r.updatedBy ?? t("common.empty") },
    { key: "updated", header: t("common.updatedAt"), cell: (r) => date(r.updatedAt), className: "whitespace-nowrap" },
  ];
  return (
    <>
      {isEmptyTab(hasAny, filters) ? (
        <HubEmpty title={t("training.emptyTitle")} hint={t(canManage ? "training.emptyHintManager" : "training.emptyHint")} action={add} />
      ) : (
        <>
          <HubFilterBar tab="training" filters={filters} counts={counts} shown={rows.length} placeholder={t("training.searchPlaceholder")} action={add} />
          {rows.length === 0 ? (
            <HubNoResults tab="training" />
          ) : (
            <>
              {pack.length > 0 && (
                <SectionCard title={t("training.onboardingTitle")} subtitle={t("training.onboardingSubtitle")} className="border-os-accent">
                  <ol className="space-y-2">
                    {pack.map((r, i) => (
                      <li key={r.id} className="flex flex-col gap-2 rounded-lg border border-os-line bg-os-input p-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex min-w-0 items-start gap-2">
                          <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-os-primary text-[11px] font-bold text-white" aria-label={t("training.step", { n: i + 1 })}>
                            {i + 1}
                          </span>
                          <NameCell name={r.topic} level={r.sharingLevel} url={primaryLinkUrl(r.links)} href={readHref(r)} />
                        </div>
                        <div className="flex flex-wrap gap-1.5 max-sm:[&>*]:h-9 max-sm:[&>*]:flex-1">{actions(r)}</div>
                      </li>
                    ))}
                  </ol>
                </SectionCard>
              )}
              {groups.map((g) => (
                <SectionCard key={g.role?.id ?? "general"} title={g.role?.name ?? t("training.generalGroup")} subtitle={t("common.rows", { shown: g.rows.length, total: g.rows.length })}>
                  <HubList columns={columns} rows={g.rows} rowKey={(r) => r.id} onRowClick={(r) => router.push(readHref(r))} actions={actions} />
                </SectionCard>
              ))}
            </>
          )}
        </>
      )}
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

/** Menu "⋯" của 1 bản tin (OGS-100): Duyệt · Mở nguồn · Sửa · Xoá — thay 4 nút trên dòng. Bấm dòng vẫn mở trang chi tiết (OGS-99). */
function MarketRowMenu({ row, canManage, onEdit, onDelete }: { row: MarketRow; canManage: boolean; onEdit: () => void; onDelete: () => void }) {
  const { t } = useHubT();
  const { run, busy } = useHubAction();
  const href = safeHref(primaryLinkUrl(row.links));
  return (
    <OverflowMenu
      label={t("common.actionsFor", { name: row.topic })}
      items={[
        {
          key: "approve",
          label: busy ? t("market.approving") : t("market.approve"),
          icon: <Check size={15} />,
          disabled: busy,
          hidden: !canManage || row.status !== "PENDING",
          onSelect: () => void run(() => approveHubMarketUpdate(row.id), () => ({ text: t("market.approvedToast") })),
        },
        { key: "open", label: t("common.openSource"), icon: <ExternalLink size={15} />, href: href ?? undefined, external: true, hidden: !href },
        { key: "edit", label: t("common.edit"), icon: <Pencil size={15} />, onSelect: onEdit, hidden: !canManage },
        { key: "delete", label: t("common.delete"), icon: <Trash2 size={15} />, onSelect: onDelete, danger: true, hidden: !canManage },
      ]}
    />
  );
}

/** Cột tuỳ chọn của Market Update: ẩn khi mọi bản tin đang hiện đều trống. */
const MARKET_OPTIONAL = ["source", "effectiveDate", "impact", "followUp"] as const;

export function MarketTab({ rows, filters, counts, hasAny, canManage, canViewCore }: Omit<TabProps<MarketRow>, "options">) {
  const { t, date } = useHubT();
  const [editing, setEditing] = useState<Editing<MarketRow>>(null);
  const [deleting, setDeleting] = useState<MarketRow | null>(null);
  const router = useRouter();
  const add = canManage ? <AddButton onClick={() => setEditing({ row: null })} /> : undefined;
  const groups = groupMarketUpdates(rows);
  const detailHref = (r: MarketRow) => hubDetailHref("market", r.id);
  const pending = rows.filter((r) => r.status === "PENDING").length;
  const filled = filledColumns(rows, MARKET_OPTIONAL);
  const empty = t("common.empty");
  const columns: HubColumn<MarketRow>[] = [
    { key: "topic", header: t("market.topic"), mobile: "title", cell: (r) => <NameCell name={r.topic} level={r.sharingLevel} url={primaryLinkUrl(r.links)} href={detailHref(r)} /> },
    {
      key: "status",
      header: t("market.status"),
      mobile: "status",
      className: "whitespace-nowrap",
      cell: (r) => (
        <span title={r.approvedBy ? t("market.approvedBy", { name: r.approvedBy, date: date(r.approvedAt) }) : undefined}>
          <StatusChip label={t(`marketStatus.${r.status}`)} tone={r.status === "APPROVED" ? "green" : "yellow"} />
        </span>
      ),
    },
    { key: "issue", header: t("market.issueDate"), cell: (r) => date(r.issueDate), className: "whitespace-nowrap" },
    ...(filled.has("source") ? [{ key: "source", header: t("market.source"), cell: (r: MarketRow) => <LongText value={r.source} empty={empty} />, className: "max-w-[200px]" }] : []),
    ...(filled.has("effectiveDate")
      ? [{ key: "effective", header: t("market.effectiveDate"), cell: (r: MarketRow) => date(r.effectiveDate), className: "whitespace-nowrap" }]
      : []),
    ...(filled.has("impact") ? [{ key: "impact", header: t("market.impact"), cell: (r: MarketRow) => <LongText value={r.impact} empty={empty} />, className: "max-w-[240px]" }] : []),
    ...(filled.has("followUp")
      ? [{ key: "follow", header: t("market.followUp"), cell: (r: MarketRow) => <LongText value={r.followUp} empty={empty} />, className: "max-w-[240px]" }]
      : []),
  ];
  return (
    <>
      {isEmptyTab(hasAny, filters) ? (
        <HubEmpty title={t("market.emptyTitle")} hint={t(canManage ? "market.emptyHintManager" : "market.emptyHint")} action={add} />
      ) : (
        <>
          <HubFilterBar
            tab="market"
            filters={filters}
            counts={counts}
            shown={rows.length}
            placeholder={t("market.searchPlaceholder")}
            action={add}
            extra={canManage && pending > 0 ? <StatusChip label={t("market.pendingCount", { count: pending })} tone="yellow" /> : undefined}
          />
          {rows.length === 0 ? (
            <HubNoResults tab="market" />
          ) : (
            groups.map((g) => (
              <SectionCard key={g.key} title={t(`marketCategory.${g.key}`)} subtitle={t("market.count", { count: g.rows.length })}>
                <HubList
                  columns={columns}
                  rows={g.rows}
                  rowKey={(r) => r.id}
                  onRowClick={(r) => router.push(detailHref(r))}
                  rowMenu={(r) => (
                    <MarketRowMenu row={r} canManage={canManage} onEdit={() => setEditing({ row: r })} onDelete={() => setDeleting(r)} />
                  )}
                />
              </SectionCard>
            ))
          )}
        </>
      )}
      {editing && <MarketUpdateForm key={editing.row?.id ?? "new"} open onClose={() => setEditing(null)} row={editing.row} canViewCore={canViewCore} />}
      <DeleteConfirm target={deleting ? { id: deleting.id, name: deleting.topic } : null} onCancel={() => setDeleting(null)} onConfirm={deleteHubMarketUpdate} />
    </>
  );
}
