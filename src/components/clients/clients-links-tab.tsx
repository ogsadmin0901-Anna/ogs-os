"use client";

import { useMemo, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Check, ExternalLink, Pencil, Plus, RotateCcw, Archive, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { OS_ACTION_CLASS } from "@/components/os/os-ui";
import { MOBILE_FILTER, MobileFilterCell } from "@/components/os/mobile-filter-grid";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { CustomerPicker } from "@/components/clients/customer-picker";
import { ClientTag, ClientsCard, ClientsTable, type ClientsColumn } from "@/components/clients/clients-ui";
import { Field, FORM_INPUT } from "@/components/clients/clients-form-ui";
import {
  createCustomerWorkingLink,
  deleteCustomerWorkingLink,
  setCustomerWorkingLinkStatus,
  updateCustomerWorkingLink,
} from "@/actions/customer-working-links";
import { actionErrorMessage } from "@/lib/action-error";
import {
  DEFAULT_WORKING_LINK_FILTER,
  WORKING_LINK_MSG,
  WORKING_LINK_NAME_MAX,
  WORKING_LINK_SOURCES,
  WORKING_LINK_SOURCE_LABEL,
  WORKING_LINK_STATUSES,
  WORKING_LINK_STATUS_LABEL,
  WORKING_LINK_TYPES,
  WORKING_LINK_TYPE_LABEL,
  WORKING_LINK_URL_MAX,
  emptyWorkingLinkDraft,
  filterWorkingLinks,
  isWorkingLinkFiltered,
  isWorkingLinkSource,
  isWorkingLinkStatus,
  isWorkingLinkType,
  nextWorkingLinkStatus,
  workingLinkErrors,
  type CustomerWorkingLinks,
  type WorkingLinkDraft,
  type WorkingLinkField,
  type WorkingLinkFilter,
  type WorkingLinkRow,
} from "@/lib/crm/customer-working-link-model";
import { cn } from "@/lib/utils";

// Tab "Working link" (OGS-271) của màn Khách hàng: link file làm việc (Drive, Sheet, Slides…) của khách đang chọn, như bảng "Working link"
// ở Notion OGS | Clients. Ô chọn Khách hàng (không có "Tất cả" — chưa chọn khách thì nhắc chọn). Máy tính: bảng Name · URL · Type · Source ·
// Status · Created time (kèm người thêm) · Thao tác; điện thoại (< 768px): mỗi dòng 1 thẻ (ClientsTable). Mặc định ẩn dòng Closed. Nút Thêm /
// Sửa / Đổi trạng thái / Xoá chỉ hiện khi máy chủ cho phép (cờ canAdd / canEdit / canDelete) — máy chủ kiểm lại mỗi lượt.

const BUTTON_GHOST =
  "inline-flex h-9 items-center gap-1.5 rounded-lg border border-os-line bg-os-surface px-3 text-[13px] font-medium text-os-ink hover:bg-os-page disabled:cursor-not-allowed disabled:opacity-60";
const ROW_ACTION =
  "inline-flex size-9 items-center justify-center rounded-lg border border-os-line bg-os-surface text-os-ink-soft hover:bg-os-page hover:text-os-ink disabled:cursor-not-allowed disabled:opacity-60 md:size-8";

/** Giá trị "tất cả" của 3 ô lọc. */
const ALL = "all";

const DATE_FMT = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" });

export function ClientsLinksTab({
  spaceId,
  customers,
  data,
}: {
  spaceId: string;
  customers: readonly { id: string; name: string; code: string | null }[];
  /** null = chưa chọn khách. */
  data: CustomerWorkingLinks | null;
}) {
  const t = useTranslations("components.clients.links");
  if (customers.length === 0) return <ScreenEmpty title={t("khongCoKhach")} />;
  return (
    <div className="space-y-[var(--os-block-gap)]">
      <CustomerPicker spaceId={spaceId} tab="links" customers={customers} value={data?.customer.id ?? null} allowAll={false} />
      {data ? <LinksBody key={data.customer.id} spaceId={spaceId} data={data} /> : <ScreenEmpty title={t("chonKhach")} hint={t("chonKhachGoiY")} />}
    </div>
  );
}

type DialogState = { kind: "add" } | { kind: "edit"; row: WorkingLinkRow } | { kind: "delete"; row: WorkingLinkRow } | null;

function LinksBody({ spaceId, data }: { spaceId: string; data: CustomerWorkingLinks }) {
  const t = useTranslations("components.clients.links");
  const router = useRouter();
  const [filter, setFilter] = useState<WorkingLinkFilter>(DEFAULT_WORKING_LINK_FILTER);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [, start] = useTransition();
  const shown = useMemo(() => filterWorkingLinks(data.rows, filter), [data.rows, filter]);
  const filtered = isWorkingLinkFiltered(filter);

  const addButton = data.canAdd ? (
    <button type="button" onClick={() => setDialog({ kind: "add" })} className={cn(OS_ACTION_CLASS, "h-9 px-3 text-[13px]")}>
      <Plus size={14} aria-hidden />
      {t("them")}
    </button>
  ) : null;

  function toggleStatus(row: WorkingLinkRow) {
    const next = nextWorkingLinkStatus(row.status);
    setBusyId(row.id);
    start(async () => {
      try {
        await setCustomerWorkingLinkStatus(spaceId, row.id, next);
        toast.success(next === "CLOSED" ? t("daDong", { name: row.name }) : t("daMoLai", { name: row.name }));
        router.refresh();
      } catch (err) {
        toast.error(actionErrorMessage(err, t("khongLuuDuoc")));
      } finally {
        setBusyId(null);
      }
    });
  }

  function remove(row: WorkingLinkRow) {
    setBusyId(row.id);
    start(async () => {
      try {
        await deleteCustomerWorkingLink(spaceId, row.id);
        toast.success(t("daXoa", { name: row.name }));
        setDialog(null);
        router.refresh();
      } catch (err) {
        toast.error(actionErrorMessage(err, t("khongXoaDuoc")));
      } finally {
        setBusyId(null);
      }
    });
  }

  const typeOptions = [{ value: ALL, label: t("tatCa") }, ...WORKING_LINK_TYPES.map((v) => ({ value: v, label: WORKING_LINK_TYPE_LABEL[v] }))];
  const sourceOptions = [{ value: ALL, label: t("tatCa") }, ...WORKING_LINK_SOURCES.map((v) => ({ value: v, label: WORKING_LINK_SOURCE_LABEL[v] }))];
  const statusOptions = [...WORKING_LINK_STATUSES.map((v) => ({ value: v, label: WORKING_LINK_STATUS_LABEL[v] })), { value: ALL, label: t("tatCa") }];

  const columns: ClientsColumn<WorkingLinkRow>[] = [
    { key: "name", header: t("cot.name"), cell: (r) => <span className="font-medium break-words">{r.name}</span>, className: "min-w-[160px]" },
    {
      key: "url",
      header: t("cot.url"),
      cell: (r) => (
        <a
          href={r.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t("moFile", { name: r.name })}
          title={r.url}
          className="inline-flex max-w-full items-center gap-1 text-os-accent-ink underline-offset-2 hover:underline md:max-w-[260px]"
        >
          <span className="min-w-0 break-all md:truncate md:break-normal">{r.url}</span>
          <ExternalLink size={12} aria-hidden className="shrink-0" />
        </a>
      ),
    },
    {
      key: "type",
      header: t("cot.type"),
      cell: (r) => (
        <span className="flex flex-wrap gap-1">
          {r.types.map((ty) => (
            <ClientTag key={ty}>{WORKING_LINK_TYPE_LABEL[ty]}</ClientTag>
          ))}
        </span>
      ),
    },
    { key: "source", header: t("cot.source"), cell: (r) => <span className="whitespace-normal">{WORKING_LINK_SOURCE_LABEL[r.source]}</span> },
    {
      key: "status",
      header: t("cot.status"),
      cell: (r) => <ClientTag tone={r.status === "CLOSED" ? "gray" : "plain"}>{WORKING_LINK_STATUS_LABEL[r.status]}</ClientTag>,
    },
    {
      key: "created",
      header: t("cot.createdTime"),
      cell: (r) => (
        <span className="block">
          <span className="tabular-nums">{DATE_FMT.format(new Date(r.createdAt))}</span>
          <span className="block text-[12px] text-os-muted">{t("nguoiThem", { name: r.createdByName ?? "—" })}</span>
        </span>
      ),
    },
    {
      key: "actions",
      header: t("cot.thaoTac"),
      cell: (r) => <RowActions row={r} busy={busyId === r.id} onEdit={() => setDialog({ kind: "edit", row: r })} onToggle={() => toggleStatus(r)} onDelete={() => setDialog({ kind: "delete", row: r })} />,
    },
  ];
  const hasActions = data.rows.some((r) => r.canEdit || r.canDelete);
  const visibleColumns = hasActions ? columns : columns.filter((c) => c.key !== "actions");

  return (
    <>
      <ClientsCard title={t("tieuDe")} description={t("moTa")} action={data.rows.length > 0 ? addButton : null}>
        {data.rows.length === 0 ? (
          <ScreenEmpty title={t("chuaCoLink")} hint={data.canAdd ? t("chuaCoLinkGoiYThem") : t("chuaCoLinkGoiY")} action={addButton} className="border-0 py-8" />
        ) : (
          <div className="space-y-3">
            <div className={cn("flex flex-wrap items-center gap-2", MOBILE_FILTER.grid)} data-working-link-filters>
              <MobileFilterCell>
                <CustomSelect
                  variant="filter"
                  label={t("cot.type")}
                  allValue={ALL}
                  value={filter.type || ALL}
                  onChange={(v) => setFilter((f) => ({ ...f, type: isWorkingLinkType(v) ? v : "" }))}
                  options={typeOptions}
                  aria-label={t("locType")}
                />
              </MobileFilterCell>
              <MobileFilterCell>
                <CustomSelect
                  variant="filter"
                  label={t("cot.source")}
                  allValue={ALL}
                  value={filter.source || ALL}
                  onChange={(v) => setFilter((f) => ({ ...f, source: isWorkingLinkSource(v) ? v : "" }))}
                  options={sourceOptions}
                  aria-label={t("locSource")}
                />
              </MobileFilterCell>
              <MobileFilterCell>
                <CustomSelect
                  variant="filter"
                  label={t("cot.status")}
                  allValue={ALL}
                  value={filter.status || ALL}
                  onChange={(v) => setFilter((f) => ({ ...f, status: isWorkingLinkStatus(v) ? v : "" }))}
                  options={statusOptions}
                  aria-label={t("locStatus")}
                />
              </MobileFilterCell>
              <p className="text-[12px] text-os-muted max-sm:col-span-2 sm:ml-auto">{t("dangHien", { shown: shown.length, total: data.rows.length })}</p>
            </div>
            {shown.length === 0 ? (
              <ScreenNoResults
                title={t("khongKhop")}
                hint={filter.status === "ACTIVE" && data.rows.some((r) => r.status === "CLOSED") ? t("khongKhopGoiYClosed") : t("khongKhopGoiY")}
                onClear={filtered ? () => setFilter(DEFAULT_WORKING_LINK_FILTER) : undefined}
                className="border-0"
              />
            ) : (
              <ClientsTable ariaLabel={t("bang")} columns={visibleColumns} rows={shown} rowKey={(r) => r.id} minWidth="min-w-[900px]" />
            )}
            {data.truncated && <p className="text-[12px] text-os-muted">{t("gioiHan")}</p>}
          </div>
        )}
        <p className="mt-3 text-[12px] text-os-muted">{t("ghiChuInternal")}</p>
      </ClientsCard>

      {(dialog?.kind === "add" || dialog?.kind === "edit") && (
        <LinkFormDialog spaceId={spaceId} customerId={data.customer.id} row={dialog.kind === "edit" ? dialog.row : null} onClose={() => setDialog(null)} />
      )}
      <ConfirmDialog
        open={dialog?.kind === "delete"}
        variant="danger"
        title={t("xoaTieuDe")}
        description={dialog?.kind === "delete" ? t("xoaMoTa", { name: dialog.row.name }) : undefined}
        confirmLabel={t("xoa")}
        busy={dialog?.kind === "delete" && busyId === dialog.row.id}
        busyLabel={t("dangXoa")}
        onConfirm={() => dialog?.kind === "delete" && remove(dialog.row)}
        onCancel={() => setDialog(null)}
      />
    </>
  );
}

function RowActions({ row, busy, onEdit, onToggle, onDelete }: { row: WorkingLinkRow; busy: boolean; onEdit: () => void; onToggle: () => void; onDelete: () => void }) {
  const t = useTranslations("components.clients.links");
  if (!row.canEdit && !row.canDelete) return <span className="text-os-muted">—</span>;
  const toggleLabel = row.status === "ACTIVE" ? t("dongLink") : t("moLai");
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {row.canEdit && (
        <>
          <button type="button" onClick={onEdit} disabled={busy} aria-label={t("suaTen", { name: row.name })} title={t("sua")} className={ROW_ACTION}>
            <Pencil size={14} aria-hidden />
          </button>
          <button type="button" onClick={onToggle} disabled={busy} aria-label={`${toggleLabel}: ${row.name}`} title={toggleLabel} className={ROW_ACTION}>
            {row.status === "ACTIVE" ? <Archive size={14} aria-hidden /> : <RotateCcw size={14} aria-hidden />}
          </button>
        </>
      )}
      {row.canDelete && (
        <button type="button" onClick={onDelete} disabled={busy} aria-label={t("xoaTen", { name: row.name })} title={t("xoa")} className={cn(ROW_ACTION, "hover:text-os-danger")}>
          <Trash2 size={14} aria-hidden />
        </button>
      )}
    </span>
  );
}

/** Câu lỗi (máy chủ / model) → khoá chữ hiển thị theo ngôn ngữ. */
const ERROR_KEY: Readonly<Record<string, string>> = {
  [WORKING_LINK_MSG.nameRequired]: "loi.name",
  [WORKING_LINK_MSG.urlRequired]: "loi.urlTrong",
  [WORKING_LINK_MSG.urlInvalid]: "loi.urlSai",
  [WORKING_LINK_MSG.typeRequired]: "loi.type",
  [WORKING_LINK_MSG.sourceRequired]: "loi.source",
};

function LinkFormDialog({ spaceId, customerId, row, onClose }: { spaceId: string; customerId: string; row: WorkingLinkRow | null; onClose: () => void }) {
  const t = useTranslations("components.clients.links");
  const router = useRouter();
  const [draft, setDraft] = useState<WorkingLinkDraft>(() => (row ? { name: row.name, url: row.url, types: [...row.types], source: row.source } : emptyWorkingLinkDraft()));
  const [errors, setErrors] = useState<Partial<Record<WorkingLinkField, string>>>({});
  const [pending, start] = useTransition();
  const set = (patch: Partial<WorkingLinkDraft>, field: WorkingLinkField) => {
    setDraft((d) => ({ ...d, ...patch }));
    setErrors((e) => ({ ...e, [field]: undefined }));
  };
  const errorText = (field: WorkingLinkField): string | null => {
    const msg = errors[field];
    return msg ? t(ERROR_KEY[msg] ?? "loi.chung") : null;
  };
  const sourceOptions = [
    ...(draft.source ? [] : [{ value: "", label: t("chonSource") }]),
    ...WORKING_LINK_SOURCES.map((v) => ({ value: v, label: WORKING_LINK_SOURCE_LABEL[v] })),
  ];

  function submit() {
    const found = workingLinkErrors(draft);
    if (Object.keys(found).length > 0) {
      setErrors(found);
      return;
    }
    start(async () => {
      try {
        if (row) await updateCustomerWorkingLink(spaceId, row.id, draft);
        else await createCustomerWorkingLink(spaceId, customerId, draft);
        toast.success(row ? t("daLuu", { name: draft.name.trim() }) : t("daThem", { name: draft.name.trim() }));
        onClose();
        router.refresh();
      } catch (err) {
        // Giữ nguyên hộp thoại + dữ liệu đã nhập để sửa rồi lưu lại.
        toast.error(actionErrorMessage(err, t("khongLuuDuoc")));
      }
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{row ? t("suaLink") : t("themLink")}</DialogTitle>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="space-y-4"
        >
          <div className="grid gap-3">
            <Field label={t("cot.name")} required error={errorText("name")}>
              {(id, describedBy) => (
                <input
                  id={id}
                  value={draft.name}
                  maxLength={WORKING_LINK_NAME_MAX}
                  autoFocus
                  aria-invalid={!!errors.name}
                  aria-describedby={describedBy}
                  placeholder={t("nameGoiY")}
                  onChange={(e) => set({ name: e.target.value }, "name")}
                  className={FORM_INPUT}
                />
              )}
            </Field>
            <Field label={t("cot.url")} required error={errorText("url")} hint={t("urlHint")}>
              {(id, describedBy) => (
                <input
                  id={id}
                  type="url"
                  inputMode="url"
                  value={draft.url}
                  maxLength={WORKING_LINK_URL_MAX}
                  aria-invalid={!!errors.url}
                  aria-describedby={describedBy}
                  placeholder={t("urlGoiY")}
                  onChange={(e) => set({ url: e.target.value }, "url")}
                  className={FORM_INPUT}
                />
              )}
            </Field>
            <TypeChips value={draft.types} onChange={(types) => set({ types }, "types")} error={errorText("types")} />
            <Field label={t("cot.source")} required error={errorText("source")}>
              {(id) => <CustomSelect id={id} value={draft.source} onChange={(v) => set({ source: v }, "source")} options={sourceOptions} />}
            </Field>
          </div>
          <DialogFooter>
            <button type="button" onClick={onClose} disabled={pending} className={BUTTON_GHOST}>
              {t("huy")}
            </button>
            <button type="submit" disabled={pending} className={cn(OS_ACTION_CLASS, "h-9 px-4 text-[13px]")}>
              {pending ? t("dangLuu") : t("luu")}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Type (chọn nhiều) dạng chip tick. */
function TypeChips({ value, onChange, error }: { value: readonly string[]; onChange: (next: string[]) => void; error: string | null }): ReactNode {
  const t = useTranslations("components.clients.links");
  const label = t("cot.type");
  return (
    <div className="min-w-0">
      <p className="mb-1 text-[12px] font-medium text-os-muted">
        {label}
        <span className="text-os-danger"> *</span>
        <span className="font-normal"> · {t("chonNhieu")}</span>
      </p>
      <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
        {WORKING_LINK_TYPES.map((ty) => {
          const on = value.includes(ty);
          return (
            <button
              key={ty}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? value.filter((v) => v !== ty) : [...value, ty])}
              className={cn(
                "inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-[13px] font-medium transition-colors",
                on ? "border-os-accent bg-os-accent-soft text-os-accent-ink" : "border-os-line bg-os-surface text-os-ink hover:bg-os-page",
              )}
            >
              {on && <Check size={13} aria-hidden />}
              {WORKING_LINK_TYPE_LABEL[ty]}
            </button>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="mt-1 text-[12px] text-os-danger">
          {error}
        </p>
      )}
    </div>
  );
}
