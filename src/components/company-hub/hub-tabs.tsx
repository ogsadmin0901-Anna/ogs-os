"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookOpen, Check, History } from "lucide-react";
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
  TEMPLATE_KINDS,
  TEMPLATE_STATUSES,
  groupByKey,
  groupMarketUpdates,
  groupTrainingByRole,
  hubTabHref,
  onboardingPack,
  type HubTab,
} from "@/lib/company-hub/hub-model";
import type { HubFormOptions, InfoRow, MarketRow, TemplateRow, TrainingRow } from "@/lib/company-hub/hub-store";
import { CompanyInfoForm, MarketUpdateForm, TemplateForm, TrainingForm } from "@/components/company-hub/hub-forms";
import {
  AddButton,
  BTN_DANGER,
  BTN_GHOST,
  ExternalButton,
  FilterSelect,
  HubEmpty,
  HubList,
  HubNoResults,
  HubSearchBar,
  LinkWarning,
  SharingChip,
  TemplateOpenButton,
  useHubAction,
  useHubT,
  type HubColumn,
} from "@/components/company-hub/hub-ui";

// 4 tab của /company-hub (OGS-34). Dữ liệu đến từ máy chủ ĐÃ lọc theo quyền + mức chia sẻ + từ khoá (?q=). Ở đây chỉ nhóm, lọc thêm
// theo Loại / Nhóm dịch vụ / Trạng thái (Templates) và mở form. Nút Thêm / Sửa / Xoá / Duyệt chỉ khi canManage (action kiểm lại).

interface TabProps<T> {
  rows: T[];
  q: string;
  canManage: boolean;
  canViewCore: boolean;
  /** Lựa chọn của form — chỉ có khi canManage. */
  options: HubFormOptions | null;
}

/** Form đang mở: null = đóng; row null = thêm mới. */
type Editing<T> = { row: T | null } | null;

function useClearSearch(tab: HubTab) {
  const router = useRouter();
  return () => router.replace(hubTabHref(tab), { scroll: false });
}

/** Tên + chip mức chia sẻ + cảnh báo link. */
function NameCell({ name, level, url, href }: { name: string; level: TemplateRow["sharingLevel"]; url?: string | null; href?: string }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
      {href ? (
        <Link href={href} className="font-semibold text-[#1A2B20] hover:underline">
          {name}
        </Link>
      ) : (
        <span className="font-semibold text-[#1A2B20]">{name}</span>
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

export function InfoTab({ rows, q, canManage, canViewCore, options }: TabProps<InfoRow>) {
  const { t, date } = useHubT();
  const clear = useClearSearch("info");
  const [editing, setEditing] = useState<Editing<InfoRow>>(null);
  const [deleting, setDeleting] = useState<InfoRow | null>(null);
  const add = canManage ? <AddButton onClick={() => setEditing({ row: null })} /> : undefined;
  const columns: HubColumn<InfoRow>[] = [
    { key: "name", header: t("info.name"), mobile: "title", cell: (r) => <NameCell name={r.name} level={r.sharingLevel} url={r.url} /> },
    { key: "owner", header: t("common.owner"), cell: (r) => r.owner?.name ?? t("common.empty") },
    { key: "updated", header: t("common.updatedAt"), cell: (r) => date(r.updatedAt), className: "whitespace-nowrap" },
    { key: "version", header: t("common.version"), cell: (r) => r.versionLabel ?? t("common.empty") },
  ];
  const groups = groupByKey(rows, (r) => r.kind, INFO_KINDS, "OTHER");
  return (
    <>
      {rows.length === 0 && !q ? (
        <HubEmpty title={t("info.emptyTitle")} hint={t(canManage ? "info.emptyHintManager" : "info.emptyHint")} action={add} />
      ) : (
        <>
          <HubSearchBar tab="info" q={q} placeholder={t("info.searchPlaceholder")} action={add} />
          {rows.length === 0 ? (
            <HubNoResults onClear={clear} />
          ) : (
            groups.map((g) => (
              <SectionCard key={g.key} title={t(`infoKind.${g.key}`)} subtitle={t("common.rows", { shown: g.rows.length, total: g.rows.length })}>
                <HubList
                  columns={columns}
                  rows={g.rows}
                  rowKey={(r) => r.id}
                  actions={(r) => (
                    <RowActions onEdit={canManage ? () => setEditing({ row: r }) : undefined} onDelete={canManage ? () => setDeleting(r) : undefined}>
                      <ExternalButton url={r.url} label={t("common.openMaster")} primary />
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

export function TemplatesTab({ rows, q, canManage, canViewCore, options }: TabProps<TemplateRow>) {
  const { t, date } = useHubT();
  const router = useRouter();
  const clearSearch = useClearSearch("templates");
  const [kind, setKind] = useState("");
  const [group, setGroup] = useState("");
  const [status, setStatus] = useState("");
  const [editing, setEditing] = useState<Editing<TemplateRow>>(null);
  const [deleting, setDeleting] = useState<TemplateRow | null>(null);
  const add = canManage ? <AddButton onClick={() => setEditing({ row: null })} /> : undefined;
  const groupOptions = useMemo(() => [...new Set(rows.map((r) => r.serviceGroup))].sort((a, b) => a.localeCompare(b, "vi")).map((g) => ({ value: g, label: g })), [rows]);
  const filtered = rows.filter((r) => (!kind || r.kind === kind) && (!group || r.serviceGroup === group) && (!status || r.status === status));
  const detailHref = (r: TemplateRow) => `/company-hub/templates/${r.id}`;
  const columns: HubColumn<TemplateRow>[] = [
    { key: "name", header: t("templates.name"), mobile: "title", cell: (r) => <NameCell name={r.name} level={r.sharingLevel} url={r.url} href={detailHref(r)} /> },
    { key: "status", header: t("templates.status"), mobile: "status", cell: (r) => <StatusChip label={t(`templateStatus.${r.status}`)} tone={TEMPLATE_STATUS_TONE[r.status] ?? "gray"} /> },
    { key: "kind", header: t("templates.kind"), cell: (r) => t(`templateKind.${r.kind}`) },
    { key: "group", header: t("templates.serviceGroup"), cell: (r) => r.serviceGroup },
    { key: "owner", header: t("common.owner"), cell: (r) => r.owner?.name ?? t("common.empty") },
    { key: "reviewed", header: t("templates.lastReviewedAt"), cell: (r) => date(r.lastReviewedAt), className: "whitespace-nowrap" },
    { key: "version", header: t("common.version"), cell: (r) => r.versionLabel ?? t("common.empty") },
  ];
  const clearAll = () => {
    setKind("");
    setGroup("");
    setStatus("");
    if (q) clearSearch();
  };
  return (
    <>
      {rows.length === 0 && !q ? (
        <HubEmpty title={t("templates.emptyTitle")} hint={t(canManage ? "templates.emptyHintManager" : "templates.emptyHint")} action={add} />
      ) : (
        <SectionCard title={t("templates.title")} subtitle={t("common.rows", { shown: filtered.length, total: rows.length })}>
          <HubSearchBar tab="templates" q={q} placeholder={t("templates.searchPlaceholder")} action={add}>
            <FilterSelect label={t("templates.kind")} value={kind} onChange={setKind} options={TEMPLATE_KINDS.map((k) => ({ value: k, label: t(`templateKind.${k}`) }))} />
            <FilterSelect label={t("templates.serviceGroup")} value={group} onChange={setGroup} options={groupOptions} />
            <FilterSelect label={t("templates.status")} value={status} onChange={setStatus} options={TEMPLATE_STATUSES.map((s) => ({ value: s, label: t(`templateStatus.${s}`) }))} />
          </HubSearchBar>
          {filtered.length === 0 ? (
            <HubNoResults onClear={clearAll} />
          ) : (
            <HubList
              columns={columns}
              rows={filtered}
              rowKey={(r) => r.id}
              onRowClick={(r) => router.push(detailHref(r))}
              actions={(r) => (
                <RowActions onEdit={canManage ? () => setEditing({ row: r }) : undefined} onDelete={canManage ? () => setDeleting(r) : undefined}>
                  <TemplateOpenButton url={r.url} />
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

export function TrainingTab({ rows, q, canManage, canViewCore, options }: TabProps<TrainingRow>) {
  const { t, date } = useHubT();
  const clear = useClearSearch("training");
  const [editing, setEditing] = useState<Editing<TrainingRow>>(null);
  const [deleting, setDeleting] = useState<TrainingRow | null>(null);
  const add = canManage ? <AddButton onClick={() => setEditing({ row: null })} /> : undefined;
  const pack = onboardingPack(rows);
  const groups = groupTrainingByRole(rows);
  const readHref = (r: TrainingRow) => `/company-hub/training/${r.id}`;
  const actions = (r: TrainingRow) => (
    <RowActions onEdit={canManage ? () => setEditing({ row: r }) : undefined} onDelete={canManage ? () => setDeleting({ ...r }) : undefined}>
      {r.content && (
        <Link href={readHref(r)} className={BTN_GHOST}>
          <BookOpen size={12} aria-hidden /> {t("training.read")}
        </Link>
      )}
      <ExternalButton url={r.url} label={t("common.openView")} />
    </RowActions>
  );
  const columns: HubColumn<TrainingRow>[] = [
    { key: "topic", header: t("training.topic"), mobile: "title", cell: (r) => <NameCell name={r.topic} level={r.sharingLevel} url={r.url} href={r.content ? readHref(r) : undefined} /> },
    { key: "kind", header: t("training.kind"), mobile: "status", cell: (r) => <StatusChip label={t(`trainingKind.${r.kind}`)} tone={r.kind === "TEST" ? "yellow" : "blue"} /> },
    { key: "by", header: t("common.updatedBy"), cell: (r) => r.updatedBy ?? t("common.empty") },
    { key: "updated", header: t("common.updatedAt"), cell: (r) => date(r.updatedAt), className: "whitespace-nowrap" },
  ];
  return (
    <>
      {rows.length === 0 && !q ? (
        <HubEmpty title={t("training.emptyTitle")} hint={t(canManage ? "training.emptyHintManager" : "training.emptyHint")} action={add} />
      ) : (
        <>
          <HubSearchBar tab="training" q={q} placeholder={t("training.searchPlaceholder")} action={add} />
          {rows.length === 0 ? (
            <HubNoResults onClear={clear} />
          ) : (
            <>
              {pack.length > 0 && (
                <SectionCard title={t("training.onboardingTitle")} subtitle={t("training.onboardingSubtitle")} className="border-[#377301]">
                  <ol className="space-y-2">
                    {pack.map((r, i) => (
                      <li key={r.id} className="flex flex-col gap-2 rounded-lg border border-[#E5EAE6] bg-[#F3F6F4] p-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex min-w-0 items-start gap-2">
                          <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-[#1E3A2B] text-[11px] font-bold text-white" aria-label={t("training.step", { n: i + 1 })}>
                            {i + 1}
                          </span>
                          <NameCell name={r.topic} level={r.sharingLevel} url={r.url} href={r.content ? readHref(r) : undefined} />
                        </div>
                        <div className="flex flex-wrap gap-1.5 max-sm:[&>*]:h-9 max-sm:[&>*]:flex-1">{actions(r)}</div>
                      </li>
                    ))}
                  </ol>
                </SectionCard>
              )}
              {groups.map((g) => (
                <SectionCard key={g.role?.id ?? "general"} title={g.role?.name ?? t("training.generalGroup")} subtitle={t("common.rows", { shown: g.rows.length, total: g.rows.length })}>
                  <HubList columns={columns} rows={g.rows} rowKey={(r) => r.id} actions={actions} />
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

function ApproveButton({ id }: { id: string }) {
  const { t } = useHubT();
  const { run, busy } = useHubAction();
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => run(() => approveHubMarketUpdate(id), () => ({ text: t("market.approvedToast") }))}
      className="inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-md bg-amber-500 px-2.5 text-[11px] font-semibold text-white hover:bg-amber-600 disabled:opacity-60"
    >
      <Check size={12} aria-hidden /> {busy ? t("market.approving") : t("market.approve")}
    </button>
  );
}

export function MarketTab({ rows, q, canManage, canViewCore }: Omit<TabProps<MarketRow>, "options">) {
  const { t, date } = useHubT();
  const clear = useClearSearch("market");
  const [editing, setEditing] = useState<Editing<MarketRow>>(null);
  const [deleting, setDeleting] = useState<MarketRow | null>(null);
  const add = canManage ? <AddButton onClick={() => setEditing({ row: null })} /> : undefined;
  const groups = groupMarketUpdates(rows);
  const pending = rows.filter((r) => r.status === "PENDING").length;
  const multiline = (v: string | null) => (v ? <span className="whitespace-pre-line">{v}</span> : t("common.empty"));
  const columns: HubColumn<MarketRow>[] = [
    { key: "topic", header: t("market.topic"), mobile: "title", cell: (r) => <NameCell name={r.topic} level={r.sharingLevel} url={r.notionUrl} /> },
    {
      key: "status",
      header: t("market.status"),
      mobile: "status",
      cell: (r) => (
        <span title={r.approvedBy ? t("market.approvedBy", { name: r.approvedBy, date: date(r.approvedAt) }) : undefined}>
          <StatusChip label={t(`marketStatus.${r.status}`)} tone={r.status === "APPROVED" ? "green" : "yellow"} />
        </span>
      ),
    },
    { key: "issue", header: t("market.issueDate"), cell: (r) => date(r.issueDate), className: "whitespace-nowrap" },
    { key: "source", header: t("market.source"), cell: (r) => r.source ?? t("common.empty") },
    { key: "effective", header: t("market.effectiveDate"), cell: (r) => date(r.effectiveDate), className: "whitespace-nowrap" },
    { key: "impact", header: t("market.impact"), cell: (r) => multiline(r.impact), className: "max-w-[240px]" },
    { key: "follow", header: t("market.followUp"), cell: (r) => multiline(r.followUp), className: "max-w-[240px]" },
  ];
  return (
    <>
      {rows.length === 0 && !q ? (
        <HubEmpty title={t("market.emptyTitle")} hint={t(canManage ? "market.emptyHintManager" : "market.emptyHint")} action={add} />
      ) : (
        <>
          <HubSearchBar tab="market" q={q} placeholder={t("market.searchPlaceholder")} action={add}>
            {canManage && pending > 0 && <StatusChip label={t("market.pendingCount", { count: pending })} tone="yellow" />}
          </HubSearchBar>
          {rows.length === 0 ? (
            <HubNoResults onClear={clear} />
          ) : (
            groups.map((g) => (
              <SectionCard key={g.key} title={t(`marketCategory.${g.key}`)} subtitle={t("common.rows", { shown: g.rows.length, total: g.rows.length })}>
                <HubList
                  columns={columns}
                  rows={g.rows}
                  rowKey={(r) => r.id}
                  actions={(r) => (
                    <RowActions onEdit={canManage ? () => setEditing({ row: r }) : undefined} onDelete={canManage ? () => setDeleting(r) : undefined}>
                      {canManage && r.status === "PENDING" && <ApproveButton id={r.id} />}
                      <ExternalButton url={r.notionUrl} label={t("common.openNotion")} primary />
                    </RowActions>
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
