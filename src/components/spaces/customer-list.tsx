"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { Download, Plus, Search, Upload } from "lucide-react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { createCustomer, updateCustomer, deleteCustomer, deleteCustomers } from "@/actions/crm";
import { getCustomerCustomFields, getCustomerFieldValues, setCustomerFieldValue } from "@/actions/custom-fields";
import { CustomSelect } from "@/components/custom-select";
import { EmptyOptionAvatar, personOption } from "@/components/ui/person-option";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SidePanel } from "@/components/side-panel";
import { formatDate } from "@/lib/format-date";
import { PanelSection as Section } from "@/components/panel/panel-kit";
import type { CustomerListMetrics } from "@/actions/crm-customer-metrics";
import { getCustomerListSnapshot, type CustomerListSnapshot } from "@/actions/crm-customer-list";
import { effectiveStageId } from "@/lib/crm/customer-stage-model";
import { nextPartState, type PartState } from "@/lib/screen-state-model";
import { useSeededSync } from "@/hooks/use-session-sync";
import { InlineLoadError, ScreenError, ScreenForbidden, StaleDataNotice } from "@/components/screen-state";
import { CustomerListTable, type CustomerSelection, type CustomerSheetConfig } from "@/components/sales/customer/customer-list-table";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage, actionErrorSource, localizeActionText } from "@/lib/action-error";
import type { LeadOptions } from "@/actions/crm-leads";
import type { CustomerPageCrmLookups } from "@/actions/crm-customer-stages";
import { exportCustomers, type CustomerExcelMeta } from "@/actions/crm-customer-excel";
import { CustomerImportDialog } from "@/components/crm/customer-import-dialog";
import { OverflowMenu } from "@/components/os/overflow-menu";
import { downloadXlsx, exportFileName } from "@/components/crm/customer-excel-client";
import { customerCan, type CustomerCan } from "@/lib/crm/customer-permissions";
import type { SpacePermission } from "@/lib/space-permissions";
import { withCurrentPerson } from "@/lib/system-users";
import { catalogSelectOptions, defaultProfileStatusId, profileStatusLabelKey } from "@/lib/crm/customer-catalog-model";
import { StatusChip, withStatusDots } from "@/components/crm/status-chip";
import { contactFieldErrors, isActiveBlockedMessage, missingCodesFromActiveBlockedMessage, type ActiveRequirement } from "@/lib/crm/customer-info-model";
import { CLIENT_STATUS_MSG, legacyFormCancelReason, statusFromLegacyName, type ClientStatusValue } from "@/lib/crm/client-status-model";
import { CancelReasonField } from "@/components/crm/cancel-reason-field";
import { customerProfileHref } from "@/lib/crm/customer-profile-model";
import { useRememberCustomerListSearch } from "@/components/sales/customer/use-customer-list-search";
import { findDuplicateName } from "@/lib/crm/customer-name";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";
import { useAppLocale } from "@/components/i18n/use-format";

function Row({ label, cellClass, children }: { label: string; cellClass: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 py-0.5">
      <Label className="w-[110px] shrink-0 text-[12px] font-medium text-slate-500">{label}</Label>
      <div className={`min-w-0 flex-1 ${cellClass}`}>{children}</div>
    </div>
  );
}

// Neutral phẳng — control xám nhạt, không tô màu (đồng bộ panel-kit).
const ownerColor = "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-slate-200 [&_button]:bg-white [&_button]:text-slate-700 [&_button]:font-medium [&_button:hover]:bg-slate-50";
const ghostClass = "[&_button]:h-8 [&_button]:border-transparent [&_button]:bg-transparent [&_button]:px-2 [&_button:hover]:bg-slate-100 [&_input]:h-8 [&_input]:border-transparent [&_input]:bg-transparent [&_input]:px-2 [&_input:hover]:bg-slate-100 [&_input:focus]:bg-white [&_input:focus]:border-blue-400 [&_textarea]:border-transparent [&_textarea]:bg-transparent [&_textarea:hover]:bg-slate-100 [&_textarea:focus]:bg-white [&_textarea:focus]:border-blue-400";

// Như ghostClass nhưng chỉ cho ô nhập — nút chữ nằm dưới ô (vd "Dùng tên công ty") giữ cỡ riêng.
const ghostInputClass = "[&_input]:h-8 [&_input]:border-transparent [&_input]:bg-transparent [&_input]:px-2 [&_input:hover]:bg-slate-100 [&_input:focus]:bg-white [&_input:focus]:border-blue-400";

interface Customer {
  id: string; name: string; email: string | null; phone: string | null;
  company: string | null; address: string | null; notes: string | null;
  tags: string | null; createdAt: Date;
  owner: { id: string; name: string } | null;
  _count: { deals: number };
  code?: string | null;
  leadSource?: { id: string; name: string; color: string } | null;
  // Hồ sơ khách — cột ẩn / hiện ở danh sách (EXC-1477).
  country?: string | null;
  province?: string | null;
  startDate?: Date | string | null;
  referrer?: { id: string; name: string } | null;
  strengths?: string | null;
  weaknesses?: string | null;
  // OGS-57 — Ngành, Trạng thái hồ sơ (id danh mục). OGS-93: Mã cũ không còn hiện.
  industryId?: string | null;
  profileStatusId?: string | null;
  // OGS-59 / OGS-128 — Pháp nhân ký HĐ (bắt buộc khi chuyển Active).
  legalEntity?: string | null;
  // OGS-169 — trạng thái khách 5 giá trị + lý do hủy (chọn Cancel phải nhập lý do).
  status?: ClientStatusValue;
  cancelReason?: string | null;
}
interface Member { id: string; name: string; avatarUrl?: string | null }

function Modal({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/30" onClick={onClose}>
      <div className="w-full max-w-lg rounded-lg bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>,
    document.body
  );
}

const EMPTY_LEAD_OPTIONS: LeadOptions = { sources: [], products: [], stages: [], customerGroups: [], industries: [], profileStatuses: [] };

/**
 * Quyền của người xem — chỉ để ẩn nút, server kiểm lại. `create` = "customer.create"; sửa / xoá tính THEO TỪNG khách từ
 * `permissions` (customer.edit / edit_own / delete / delete_own) + người phụ trách (customerCan).
 */
export interface CustomerListPermissions {
  create: boolean;
  permissions: readonly SpacePermission[];
  meId: string;
}

/** Cờ của panel: sửa / xoá / đổi người phụ trách trên 1 khách + có quyền sửa khách của mình (để báo đúng lý do chỉ xem). */
type PanelCan = CustomerCan & { editOwnKey: boolean };

function canOnCustomer(can: CustomerListPermissions, customer: Customer): PanelCan {
  const has = (key: SpacePermission) => can.permissions.includes(key);
  return { ...customerCan(has, can.meId, customer.owner?.id), editOwnKey: has("customer.edit_own") };
}

const NO_METRICS: CustomerListMetrics = { salesVisible: false, byCustomer: {} };

/**
 * Phần chỉ số deal (OGS-63): tải lỗi riêng phần này thì giữ số cũ của lần trước + mốc giờ (cờ "Số liệu cũ"), chưa lần nào được thì báo
 * lỗi + Thử lại — không lặng lẽ ẩn cột Deal mở như trước. Nhận mỗi bản dữ liệu mới (`snapshot` đổi) đúng 1 lần.
 */
function useMetricsPart(snapshot: CustomerListSnapshot, at: number | null): PartState<CustomerListMetrics> {
  const [part, setPart] = useState(() => nextPartState<CustomerListMetrics>(null, snapshot.metrics, at ?? 0));
  const [seen, setSeen] = useState(snapshot);
  if (seen !== snapshot) {
    setSeen(snapshot);
    setPart((prev) => nextPartState(prev, snapshot.metrics, at ?? 0));
  }
  return part;
}

export function CustomerList({ snapshot, members, spaceId, today, leadOptions = EMPTY_LEAD_OPTIONS, excelMeta = null, spaceKey = "", can, picPeople, crmLookups = null, customerImportHref = null }: {
  /** Khách + chỉ số deal + trường tuỳ chỉnh do máy chủ dựng (getCustomerListSnapshot); kéo xuống / Thử lại → bản mới. */
  snapshot: CustomerListSnapshot;
  members: Member[];
  /** Người trong ô lọc PIC (thành viên + người đã rời space còn phụ trách khách, không bot / admin). */
  picPeople?: Member[];
  spaceId: string;
  /** "YYYY-MM-DD" hôm nay giờ VN. */
  today: string;
  /** Nguồn lead + nhóm khách — cột, bộ lọc, form khách. */
  leadOptions?: LeadOptions;
  /** Quyền + danh mục Import / Export Excel; null = ẩn nút. */
  excelMeta?: CustomerExcelMeta | null;
  spaceKey?: string;
  can: CustomerListPermissions;
  /** Stage + Product line cho cột Sheet (EXC-2191); null = ẩn cột Stage, Product line chỉ xem. */
  crmLookups?: CustomerPageCrmLookups | null;
  /** Có → mục "Nhập khách" mở Cài đặt CRM → Nhập khách (OGS-92) — chỉ Admin hệ thống ở space CRM; null = hộp nhập Excel nếu có quyền (máy chủ kiểm lại). */
  customerImportHref?: string | null;
}) {
  const t = useTranslations("components.spaces.customerList");
  // OGS-210: nhớ bộ lọc đang dùng để nút "Danh sách" ở hồ sơ khách quay về đúng danh sách này.
  const rememberListSearch = useRememberCustomerListSearch(spaceId);
  const router = useRouter();
  // 5 trạng thái (OGS-63): Thử lại tải lại ở client (nút Làm mới bỏ ở OGS-113 — kéo xuống để tải lại); mất mạng → giữ danh sách cũ + cờ "Số liệu cũ – cập nhật lúc hh:mm".
  const sync = useSeededSync(snapshot, () => getCustomerListSnapshot(spaceId), t("khongTaiDuocDanhSach"));
  const live = sync.data ?? snapshot;
  const metricsPart = useMetricsPart(live, sync.lastSuccessAt);
  const metricsData = metricsPart.value ?? NO_METRICS;
  const metrics = metricsData.byCustomer;
  const showSales = metricsData.salesVisible;
  const customFields = live.fieldData.fields;
  const fieldValues = live.fieldData.values;
  // Cột Stage của Sheet: khách chưa xếp stage hiện ở stage đầu.
  const customers = useMemo<Customer[]>(
    () =>
      crmLookups
        ? live.customers.map((c) => ({ ...c, customerStageId: effectiveStageId(c.customerStageId, crmLookups.stages) }))
        : live.customers,
    [live.customers, crmLookups],
  );
  const [search, setSearch] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [visibleIds, setVisibleIds] = useState<string[] | null>(null);
  // Khung bên phải: giữ id (không giữ bản chép) → sau khi lưu + refresh, phần xem hiện dữ liệu mới; khách bị xoá → khung tự đóng.
  const [panelId, setPanelId] = useState<string | null>(null);
  const panelCustomer = panelId ? customers.find((c) => c.id === panelId) ?? null : null;
  // Mở / đổi khách → luôn về chế độ xem; "Sửa" mới hiện form cũ.
  const [panelEditing, setPanelEditing] = useState(false);
  const panelCan = panelCustomer ? canOnCustomer(can, panelCustomer) : null;
  function openPanel(id: string | null) {
    setPanelId(id);
    setPanelEditing(false);
  }
  // Chọn nhiều để xoá: chỉ khi có quyền xoá khách (của mình hoặc của người khác); từng khách theo quyền + người phụ trách.
  const canBulkDelete = can.permissions.includes("customer.delete") || can.permissions.includes("customer.delete_own");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [confirmBulk, setConfirmBulk] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  const selection = useMemo<CustomerSelection | undefined>(
    () =>
      canBulkDelete
        ? { selected, onChange: setSelected, canSelect: (c) => canOnCustomer(can, c as Customer).delete }
        : undefined,
    [canBulkDelete, selected, can],
  );

  // Sheet (EXC-2027): ô chọn dùng cùng danh mục với panel khách; quyền sửa THEO TỪNG khách (server kiểm lại từng ô).
  const sheet = useMemo<CustomerSheetConfig>(
    () => ({
      lookups: {
        members,
        sources: leadOptions.sources,
        groups: leadOptions.customerGroups,
        productLines: crmLookups?.productLines,
        stages: crmLookups?.stages,
      },
      people: members,
      canOn: (c) => canOnCustomer(can, c as Customer),
      onSaved: () => router.refresh(),
    }),
    [members, leadOptions, crmLookups, can, router],
  );

  async function handleBulkDelete() {
    setBulkDeleting(true);
    try {
      const result = await deleteCustomers(spaceId, [...selected]);
      setConfirmBulk(false);
      setSelected(new Set(result.skipped.map((s) => s.id).filter((id) => selected.has(id))));
      if (result.deleted.length > 0) toast.success(t("daXoaKhachHang", { deleted: result.deleted.length }));
      if (result.skipped.length > 0) {
        const lines = result.skipped.slice(0, 5).map((s) => `${s.name}: ${s.reason}`);
        if (result.skipped.length > 5) lines.push(t("vaKhachKhac", { value: result.skipped.length - 5 }));
        toast.warning(t("khachKhongXoaDuocVan", { length: result.skipped.length }), { description: lines.join(" · "), duration: 10000 });
      }
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongXoaDuocKhachHang")));
    } finally {
      setBulkDeleting(false);
    }
  }

  // Xuất đúng các khách đang hiện theo bộ lọc + tìm kiếm.
  async function handleExport() {
    setExporting(true);
    try {
      const data = await exportCustomers(spaceId, visibleIds);
      await downloadXlsx(exportFileName(spaceKey), [{ name: "Khách hàng", rows: [data.headers, ...data.rows], widths: data.headers.map((h) => Math.max(12, h.length + 4)) }]);
      toast.success(t("daXuatKhach", { length: data.rows.length }));
      if (data.truncated) toast.warning(t("chiXuat20000Khach"));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("xuatExcelKhongThanhCong")));
    } finally {
      setExporting(false);
    }
  }

  // 1 mục "Nhập khách" (OGS-113 Q2-A — gộp 2 nút cũ, không ai mất chức năng): Admin hệ thống ở space CRM → Cài đặt CRM → Nhập khách
  // (OGS-91/92, giữ mã KH, hoàn tác); người khác có quyền nhập → hộp nhập Excel; không có quyền → ẩn.
  const importAction: { href?: string; onSelect?: () => void } | null = customerImportHref
    ? { href: customerImportHref }
    : excelMeta?.canImport
      ? { onSelect: () => setShowImport(true) }
      : null;

  // Máy chủ từ chối khi tải lại (mất quyền / space không còn) → không hiện danh sách cũ.
  if (sync.forbidden !== null) return <ScreenForbidden title={t("khongXemDuocDanhSach")} message={sync.forbidden} />;
  if (!sync.data) {
    return <ScreenError title={t("khongTaiDuocDanhSach")} message={sync.errorMessage ?? undefined} onRetry={sync.refresh} retrying={sync.loading} />;
  }

  return (
    <div className="space-y-3" onClickCapture={rememberListSearch}>
      {/* Thanh nút (OGS-113). Điện thoại: ô tìm + nút "⋯" (Nhập khách, Xuất Excel) cùng 1 hàng — tải lại bằng kéo xuống (PullToRefresh của
          layout gọi router.refresh → trang gửi bản dữ liệu mới, useSeededSync nhận), thêm khách bằng nút "+" nổi (Tạo nhanh → Khách).
          Máy tính: ô tìm bên trái, 1 hàng nút căn phải Nhập khách · Xuất Excel · Thêm khách hàng (nút chính). */}
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1 md:max-w-[320px]">
          <Search size={14} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("timTenMaKHMa")} aria-label={t("timKhachHang")}
            className="h-11 w-full rounded-[var(--os-radius)] border border-[var(--os-line)] bg-white pl-9 pr-3 text-[14px] focus:outline-none focus:ring-1 focus:ring-blue-400 md:h-8 md:text-[13px]" />
        </div>
        {/* Máy tính */}
        <div className="ml-auto hidden shrink-0 items-center gap-2 md:flex">
          {importAction?.href ? (
            <Link href={importAction.href} title={t("nhapKhachHint")} className="os-btn os-btn-sm os-btn-secondary">
              <Upload size={14} aria-hidden />
              {t("nhapKhach")}
            </Link>
          ) : importAction ? (
            <button type="button" onClick={importAction.onSelect} className="os-btn os-btn-sm os-btn-secondary">
              <Upload size={14} aria-hidden />
              {t("nhapKhach")}
            </button>
          ) : null}
          {excelMeta?.canExport && (
            <button type="button" onClick={handleExport} disabled={exporting} aria-busy={exporting || undefined} className="os-btn os-btn-sm os-btn-secondary">
              <Download size={14} aria-hidden />
              {exporting ? t("dangXuat") : t("exportExcel")}
            </button>
          )}
          {can.create && (
            <button type="button" onClick={() => setShowCreate(true)} className="os-btn os-btn-sm os-btn-primary">
              <Plus size={14} aria-hidden />
              {t("themKhachHang")}
            </button>
          )}
        </div>
        {/* Điện thoại */}
        <div className="shrink-0 md:hidden">
          <OverflowMenu
            label={t("thaoTacKhac")}
            items={[
              importAction
                ? { key: "import", label: t("nhapKhach"), icon: <Upload size={16} />, href: importAction.href, onSelect: importAction.onSelect }
                : { key: "import", label: t("nhapKhach"), hidden: true },
              { key: "export", label: exporting ? t("dangXuat") : t("exportExcel"), icon: <Download size={16} />, onSelect: () => void handleExport(), disabled: exporting, hidden: !excelMeta?.canExport },
            ]}
          />
        </div>
      </div>

      {/* Thanh thao tác hàng loạt — hiện khi đã chọn khách */}
      {selected.size > 0 && (
        <div role="region" aria-label={t("thaoTacVoiKhachDa")}
          className="sticky top-0 z-10 flex flex-wrap items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2">
          <span className="text-[12px] font-semibold text-blue-800">{t("daChonKhach", { size: selected.size })}</span>
          <button type="button" onClick={() => setSelected(new Set())} className="text-[12px] font-medium text-blue-700 hover:underline">{t("boChon")}</button>
          <div className="flex-1" />
          <button type="button" onClick={() => setConfirmBulk(true)}
            className="flex h-8 items-center gap-1.5 rounded-md bg-red-600 px-3 text-[12px] font-semibold text-white hover:bg-red-700">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2" /></svg>
            {t("xoaKhach", { size: selected.size })}
          </button>
        </div>
      )}

      {/* Lỗi đồng bộ (OGS-63 mục 5): cả danh sách tải lại lỗi → giữ số cũ + cờ; chỉ phần số deal lỗi → cờ riêng cho phần đó. */}
      {sync.failed && sync.lastSuccessAt !== null ? (
        <StaleDataNotice updatedAt={sync.lastSuccessAt} onRetry={sync.refresh} retrying={sync.loading} />
      ) : metricsPart.failed ? (
        metricsPart.value && metricsPart.at !== null ? (
          <StaleDataNotice updatedAt={metricsPart.at} detail={t("khongTaiLaiDuocSo")} onRetry={sync.refresh} retrying={sync.loading} />
        ) : (
          <InlineLoadError message={t("khongTaiDuocSoDeal")} onRetry={sync.refresh} retrying={sync.loading} />
        )
      ) : null}

      {/* Bảng khách + chỉ số bán hàng + lọc nhanh */}
      <CustomerListTable
        spaceId={spaceId}
        customers={customers}
        metrics={metrics}
        showSales={showSales}
        today={today}
        search={search}
        onClearSearch={() => setSearch("")}
        emptyAction={can.create ? (
          <button type="button" onClick={() => setShowCreate(true)} className="os-btn os-btn-sm os-btn-primary">
            <Plus size={14} aria-hidden />
            {t("themKhachHang")}
          </button>
        ) : undefined}
        leadOptions={leadOptions}
        customFields={customFields}
        fieldValues={fieldValues}
        members={members}
        picPeople={picPeople}
        meId={can.meId}
        onVisibleChange={setVisibleIds}
        selection={selection}
        sheet={sheet}
        onOpen={(id) => openPanel(id)}
        activeId={panelCustomer?.id ?? null}
      />

      {/* Side Panel — mở ở chế độ xem nhanh; có quyền sửa thì bấm "Sửa" để ra form cũ */}
      {/* Máy tính: panel 2 cột bên phải bảng (dockKey — OGS-74); màn nhỏ: phủ lên trang, điện thoại rộng hết màn có nút Quay lại. */}
      <SidePanel open={!!panelCustomer} onClose={() => openPanel(null)} title={panelCustomer?.name ?? t("khachHang")} dockKey="crm-customers"
        headerExtra={panelCustomer ? (
          <>
            {panelCan?.edit && (panelEditing ? (
              <button type="button" onClick={() => setPanelEditing(false)}
                className="flex h-7 items-center rounded-md border border-slate-200 bg-white px-2.5 text-[12px] font-semibold text-slate-700 hover:bg-slate-50">
                {t("xong")}
              </button>
            ) : (
              <button type="button" onClick={() => setPanelEditing(true)}
                className="flex h-7 items-center gap-1 rounded-md bg-blue-600 px-2.5 text-[12px] font-semibold text-white hover:bg-blue-700">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" /></svg>
                {t("sua")}
              </button>
            ))}
            <Link href={`/spaces/${spaceId}/customers/${panelCustomer.id}`} className="whitespace-nowrap text-[12px] font-medium text-blue-600 hover:underline">{t("moTrangKhachHang")}</Link>
          </>
        ) : undefined}>
        {panelCustomer && panelCan && (
          panelEditing && panelCan.edit ? (
            <CustomerPanelContent key={panelCustomer.id} customer={panelCustomer} members={members} spaceId={spaceId} leadOptions={leadOptions}
              can={panelCan} />
          ) : (
            <CustomerQuickView key={panelCustomer.id} customer={panelCustomer} leadOptions={leadOptions} />
          )
        )}
      </SidePanel>

      {/* Create Modal */}
      {showCreate && can.create && (
        <CreateCustomerModal members={members} spaceId={spaceId} leadOptions={leadOptions} customers={customers}
          onClose={() => setShowCreate(false)}
          onSuccess={(id) => { setShowCreate(false); router.push(`/spaces/${spaceId}/customers/${id}`); }} />
      )}
      {showImport && excelMeta && <CustomerImportDialog spaceId={spaceId} meta={excelMeta} onClose={() => setShowImport(false)} />}
      <ConfirmDialog
        open={confirmBulk}
        variant="danger"
        title={t("xoaKhachHang", { size: selected.size })}
        description={t("khachBiXoaKemHoat")}
        confirmLabel={t("xoaKhach", { size: selected.size })}
        cancelLabel={t("huy")}
        busy={bulkDeleting}
        busyLabel={t("dangXoa")}
        onConfirm={handleBulkDelete}
        onCancel={() => setConfirmBulk(false)}
      />
    </div>
  );
}

// ========== Xem nhanh (chỉ đọc) ==========
function ViewRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-1.5">
      <dt className="w-[130px] shrink-0 pt-px text-[12px] font-medium text-slate-500">{label}</dt>
      <dd className="m-0 min-w-0 flex-1 break-words text-[13px] text-slate-800">{children}</dd>
    </div>
  );
}

const EMPTY_VALUE = <span className="text-slate-400">—</span>;
/** Chuỗi trống / chỉ khoảng trắng → "—". */
function textOrDash(v: string | null | undefined): React.ReactNode {
  return v && v.trim() ? v : EMPTY_VALUE;
}

/** Tên mục danh mục (Ngành / Trạng thái) theo id; không có → "—". `label` đổi tên gốc ra chữ hiển thị (vd trạng thái theo ngôn ngữ). */
function catalogName(items: readonly { id: string; name: string }[], id: string | null | undefined, label?: (name: string) => string): React.ReactNode {
  const name = id ? items.find((x) => x.id === id)?.name : null;
  return textOrDash(name && label ? label(name) : name);
}

/** Chip Trạng thái hồ sơ theo id (màu của danh mục — OGS-124); không có → "—". */
function statusChipOf(items: LeadOptions["profileStatuses"], id: string | null | undefined, label: (name: string) => string): React.ReactNode {
  const item = id ? items.find((x) => x.id === id) : undefined;
  return item ? <StatusChip color={item.color}>{label(item.name)}</StatusChip> : EMPTY_VALUE;
}

function CustomerQuickView({ customer, leadOptions }: { customer: Customer; leadOptions: LeadOptions }) {
  const t = useTranslations("components.spaces.customerList");
  // Trạng thái chuẩn theo ngôn ngữ — cùng chữ với chip trên thẻ khách (OGS-113).
  const tlProfileStatus = useTranslations("common.profileStatusName");
  const profileStatusText = (name: string) => {
    const key = profileStatusLabelKey(name);
    return key ? tlProfileStatus(key) : name;
  };
  const phone = customer.phone?.trim();
  const email = customer.email?.trim();
  return (
    <div className="bg-white p-4">
      <div className="px-1 pb-3">
        <div className="break-words text-[18px] font-bold text-slate-900">{customer.name}</div>
      </div>
      <dl className="m-0 border-t border-slate-200/70 px-1 pt-2">
        <ViewRow label={t("maKH")}>{customer.code?.trim() ? <span className="font-mono">{customer.code}</span> : EMPTY_VALUE}</ViewRow>
        <ViewRow label={t("trangThai")}>{statusChipOf(leadOptions.profileStatuses, customer.profileStatusId, profileStatusText)}</ViewRow>
        <ViewRow label={t("nganh")}>{catalogName(leadOptions.industries, customer.industryId)}</ViewRow>
        <ViewRow label={t("soDienThoai")}>
          {phone ? (
            <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} title={t("goiDien")} className="font-medium text-blue-700 hover:underline">{phone}</a>
          ) : EMPTY_VALUE}
        </ViewRow>
        <ViewRow label={t("email")}>
          {email ? <a href={`mailto:${email}`} className="text-blue-700 hover:underline">{email}</a> : EMPTY_VALUE}
        </ViewRow>
        <ViewRow label={t("congTy")}>{textOrDash(customer.company)}</ViewRow>
        <ViewRow label={t("phapNhanKyHD")}>{textOrDash(customer.legalEntity)}</ViewRow>
        <ViewRow label={t("diaChi")}>{textOrDash(customer.address)}</ViewRow>
        <ViewRow label={t("nguoiPhuTrach")}>{textOrDash(customer.owner?.name)}</ViewRow>
        <ViewRow label={t("nguonLead")}>{textOrDash(customer.leadSource?.name)}</ViewRow>
        <ViewRow label={t("ghiChu")}>
          {customer.notes?.trim() ? <span className="whitespace-pre-wrap">{customer.notes}</span> : EMPTY_VALUE}
        </ViewRow>
      </dl>
    </div>
  );
}

// ========== Customer Panel ==========
interface CustomFieldDef { id: string; name: string; type: string; options: string | null }
interface CustomFieldVal { customField: CustomFieldDef; value: string }

function sourceSelectOptions(t: Translate, options: LeadOptions, current: string) {
  return options.sources
    .filter((s) => s.active || s.id === current)
    .map((s) => ({ value: s.id, label: s.active ? s.name : t("ngungDung", { name: s.name }) }));
}

function CustomerPanelContent({ customer, members, spaceId, leadOptions, can }: { customer: Customer; members: Member[]; spaceId: string; leadOptions: LeadOptions; can: PanelCan }) {
  const locale = useAppLocale();
  const t = useTranslations("components.spaces.customerList");
  const router = useRouter();
  // Khách của người khác (có quyền sửa khách của mình) → nói rõ lý do; không có quyền sửa nào → câu cũ.
  const readOnlyNote = can.editOwnKey
    ? t("chiXemKhachCuaNguoi")
    : t("chiXemCanQuyenSua");
  const [name, setName] = useState(customer.name);
  const [email, setEmail] = useState(customer.email ?? "");
  const [phone, setPhone] = useState(customer.phone ?? "");
  const [company, setCompany] = useState(customer.company ?? "");
  const [address, setAddress] = useState(customer.address ?? "");
  const [tags, setTags] = useState(customer.tags ?? "");
  const [ownerId, setOwnerId] = useState(customer.owner?.id ?? "");
  const [notes, setNotes] = useState(customer.notes ?? "");
  const [leadSourceId, setLeadSourceId] = useState(customer.leadSource?.id ?? "");
  const [industryId, setIndustryId] = useState(customer.industryId ?? "");
  const [profileStatusId, setProfileStatusId] = useState(customer.profileStatusId ?? "");
  const [legalEntity, setLegalEntity] = useState(customer.legalEntity ?? "");
  // Giá trị đã lưu gần nhất — rời ô mà không đổi thì không gọi lưu (bấm "Dùng tên công ty" cũng làm ô mất focus).
  const savedLegalEntity = useRef((customer.legalEntity ?? "").trim());
  const legalEntityRef = useRef<HTMLInputElement>(null);
  const ownerSelectId = `customer-panel-owner-${customer.id}`;
  const [nameError, setNameError] = useState<string | null>(null);
  // OGS-59: chặn chuyển Active (thiếu pháp nhân / PIC / đầu mối chính) → báo ngay dưới ô Trạng thái, ô quay về giá trị cũ.
  const [statusError, setStatusError] = useState<string | null>(null);
  // OGS-169: chọn Cancel (Đã hủy) ở ô Trạng thái → chưa lưu ngay, mở ô Lý do hủy (bắt buộc) + nút Lưu / Huỷ.
  const [cancelPending, setCancelPending] = useState<{ prev: string; reason: string; error: string | null } | null>(null);
  const statusNameOf = (id: string) => leadOptions.profileStatuses.find((s) => s.id === id)?.name ?? null;

  // Custom fields
  const [customFields, setCustomFields] = useState<CustomFieldDef[]>([]);
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [fieldsLoaded, setFieldsLoaded] = useState(false);

  useEffect(() => {
    Promise.all([
      getCustomerCustomFields(spaceId),
      getCustomerFieldValues(customer.id),
    ]).then(([fields, values]) => {
      setCustomFields(fields);
      const map: Record<string, string> = {};
      values.forEach((v: CustomFieldVal) => { map[v.customField.id] = v.value; });
      setFieldValues(map);
      setFieldsLoaded(true);
    }).catch((err) => {
      toast.error(actionErrorMessage(err, t("failedToLoadCustomFields")));
      // Still mark loaded so the panel renders the rest instead of hanging.
      setFieldsLoaded(true);
    });
  }, [spaceId, customer.id, t]);

  // Auto-save
  async function autoSave(patch: Record<string, unknown>) {
    try { await updateCustomer(customer.id, patch); router.refresh(); }
    catch (err) { toast.error(actionErrorMessage(err, t("failedB"))); }
  }
  // Tên trùng khách khác (OGS-57) → báo dưới ô tên, không lưu.
  const onNameBlur = async () => {
    if (name === customer.name) return setNameError(null);
    try { await updateCustomer(customer.id, { name }); setNameError(null); router.refresh(); }
    catch (err) { setNameError(actionErrorMessage(err, t("khongLuuDuocTenKhach"))); }
  };
  const onIndustryChange = (v: string) => { setIndustryId(v); autoSave({ industryId: v || null }); };
  const saveStatus = async (v: string, prev: string, cancelReason?: string) => {
    try {
      await updateCustomer(customer.id, { profileStatusId: v || null, ...(cancelReason !== undefined ? { cancelReason } : {}) });
      setCancelPending(null);
      router.refresh();
    } catch (err) {
      const source = actionErrorSource(err);
      const msg = actionErrorMessage(err, t("khongDoiDuocTrangThai"));
      if (source === CLIENT_STATUS_MSG.cancelReasonRequired || source === CLIENT_STATUS_MSG.cancelReasonTooLong) {
        setCancelPending((p) => (p ? { ...p, error: msg } : p));
        return;
      }
      setCancelPending(null);
      setProfileStatusId(prev);
      if (isActiveBlockedMessage(source)) setStatusError(msg);
      else toast.error(msg);
    }
  };
  const onStatusChange = async (v: string) => {
    const prev = cancelPending?.prev ?? profileStatusId;
    setProfileStatusId(v);
    setStatusError(null);
    const cancel = legacyFormCancelReason({ currentStatus: customer.status, chosenName: statusNameOf(v), reason: "" });
    if (cancel.show && customer.status !== "CANCELLED") {
      setCancelPending({ prev, reason: "", error: null });
      return;
    }
    setCancelPending(null);
    await saveStatus(v, prev);
  };
  const confirmCancel = async () => {
    if (!cancelPending) return;
    const reason = cancelPending.reason.trim();
    if (!reason) return setCancelPending({ ...cancelPending, error: t("nhapLyDoHuy") });
    await saveStatus(profileStatusId, cancelPending.prev, reason);
  };
  const abortCancel = () => {
    if (cancelPending) setProfileStatusId(cancelPending.prev);
    setCancelPending(null);
  };
  const onEmailBlur  = () => autoSave({ email: email || null });
  const onPhoneBlur  = () => autoSave({ phone: phone || null });
  const onCompanyBlur = () => autoSave({ company: company || null });
  const onAddressBlur = () => autoSave({ address: address || null });
  const onTagsBlur    = () => autoSave({ tags: tags || null });
  const onNotesBlur   = () => autoSave({ notes: notes || null });
  const onOwnerChange = (v: string) => { setOwnerId(v); autoSave({ ownerId: v || null }); };
  const saveLegalEntity = (v: string) => {
    const next = v.trim();
    if (next === savedLegalEntity.current) return;
    savedLegalEntity.current = next;
    void autoSave({ legalEntity: next || null });
  };
  // Gợi ý từ Công ty (OGS-128): không tự điền — bấm nút mới điền và lưu (pháp nhân có thể là công ty mẹ / đối tác).
  const fillLegalEntityFromCompany = () => {
    const name = company.trim();
    if (!name) return;
    setLegalEntity(name);
    saveLegalEntity(name);
  };
  // "Nhập ngay" dưới câu báo chặn Active: Pháp nhân → con trỏ vào ô; PIC → mở ô chọn PIC; Đầu mối chính → link sang trang khách.
  const statusMissing = statusError ? missingCodesFromActiveBlockedMessage(statusError) : [];
  const goToMissing = (code: ActiveRequirement) => {
    if (code === "legalEntity") {
      const el = legalEntityRef.current;
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
      el?.focus({ preventScroll: true });
    } else if (code === "owner") {
      const el = document.getElementById(ownerSelectId);
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
      el?.click();
    }
  };
  const missingLabel: Record<ActiveRequirement, string> = {
    legalEntity: t("phapNhanKyHD"),
    owner: t("picNoiBo"),
    primaryContact: t("dauMoiChinh"),
  };
  const fixLinkClass = "shrink-0 rounded px-1 font-semibold text-blue-600 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400";
  const onSourceChange = (v: string) => { setLeadSourceId(v); autoSave({ leadSourceId: v || null }); };

  // Auto-save custom field on change
  async function saveCustomField(fieldId: string, value: string) {
    setFieldValues((prev) => ({ ...prev, [fieldId]: value }));
    try { await setCustomerFieldValue(customer.id, fieldId, value); router.refresh(); }
    catch { toast.error(t("failed")); }
  }

  async function handleDelete() {
    if (!confirm(t("deleteCustomerAllDealsWill", { name: customer.name }))) return;
    try {
      // OGS-322: chỉ CEO V6.3; khách có dữ liệu liên quan → máy chủ không xoá, báo số lượng.
      const result = await deleteCustomer(customer.id);
      if (result.status === "blocked") toast.error(localizeActionText(result.message), { duration: 10000 });
      else { toast.success(t("deleted")); router.refresh(); }
    }
    catch { toast.error(t("failed")); }
  }

  return (
    <div className="bg-white p-4 space-y-1">
      {!can.edit && <p className="px-1 text-[12px] text-slate-500">{readOnlyNote}</p>}
      {/* Không sửa được khách này (thiếu quyền / khách của người khác) → fieldset disabled khoá mọi ô, không tự lưu. */}
      <fieldset disabled={!can.edit} className="m-0 min-w-0 space-y-1 border-0 p-0">
      {/* === Card 1: Name + Notes === */}
      <Section>
        <input value={name} onChange={(e) => { setName(e.target.value); setNameError(null); }} onBlur={() => void onNameBlur()}
          aria-label={t("tenKhachHang")} aria-invalid={!!nameError} aria-describedby={nameError ? "panel-name-error" : undefined}
          className="w-full text-[18px] font-bold text-slate-900 border-0 p-0 bg-transparent focus:outline-none focus:ring-0" />
        {nameError && <p id="panel-name-error" role="alert" className="mt-1 text-[12px] text-red-600">{nameError}</p>}
        <div className="pt-3">
          <Label className="block mb-1.5 text-[12px] font-semibold text-slate-700">{t("notes")}</Label>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={onNotesBlur} rows={3}
            placeholder={t("addNotes")}
            className="w-full rounded-md border border-slate-200 px-3 py-2 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400 resize-none" />
        </div>
      </Section>

      {/* === Card 2: Details === */}
      <Section title={t("details")}>
        <div className="space-y-0.5">
          {customer.code && (
            <Row label={t("maKH")} cellClass="">
              <span className="px-2 font-mono text-[13px] text-slate-700" title={t("maDoHeThongCap")}>{customer.code}</span>
            </Row>
          )}
          <Row label={t("trangThai")} cellClass={ownerColor}>
            {/* Khách cũ chưa có trạng thái: chưa bắt buộc chọn; đã có thì không bỏ trống được. */}
            <CustomSelect value={profileStatusId} onChange={(v) => void onStatusChange(v)} placeholder={t("chuaCo")} aria-label={t("trangThaiHoSo")}
              options={withStatusDots(catalogSelectOptions(leadOptions.profileStatuses, customer.profileStatusId, customer.profileStatusId ? null : t("chuaCo")), leadOptions.profileStatuses)} />
          </Row>
          {cancelPending && (
            <div className="space-y-2 pb-2 sm:pl-[122px]">
              <CancelReasonField id={`customer-panel-cancel-${customer.id}`} value={cancelPending.reason} autoFocus error={cancelPending.error}
                onChange={(v) => setCancelPending({ ...cancelPending, reason: v, error: null })}
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400 resize-none" />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={abortCancel} className="h-8 rounded-md border border-slate-200 px-3 text-[13px] text-slate-700 hover:bg-slate-50">{t("huy")}</button>
                <button type="button" onClick={() => void confirmCancel()} className="h-8 rounded-md bg-blue-600 px-3 text-[13px] font-medium text-white hover:bg-blue-700">{t("luuTrangThai")}</button>
              </div>
            </div>
          )}
          {/* Câu báo chặn Active + nút "Nhập ngay" từng thứ còn thiếu (OGS-128) — ngoài Row để nút không nhận kiểu ô chọn. */}
          {statusError && (
            <div role="alert" className="pb-1 pl-[122px] text-[12px] text-red-600">
              <p className="m-0">{statusError}</p>
              {statusMissing.length > 0 && (
                <ul className="m-0 mt-1 list-none space-y-0.5 p-0">
                  {statusMissing.map((code) => (
                    <li key={code} className="flex flex-wrap items-center gap-x-2">
                      <span>• {missingLabel[code]}</span>
                      {code === "primaryContact" ? (
                        <Link href={customerProfileHref(`/spaces/${spaceId}/customers/${customer.id}`, "info")} className={fixLinkClass}
                          aria-label={t("nhapNgayHint", { field: missingLabel[code] })}>{t("nhapNgay")}</Link>
                      ) : code === "owner" && !can.reassign ? null : (
                        <button type="button" onClick={() => goToMissing(code)} className={fixLinkClass}
                          aria-label={t("nhapNgayHint", { field: missingLabel[code] })}>{t("nhapNgay")}</button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <Row label={t("nganh")} cellClass={ownerColor}>
            <CustomSelect value={industryId} onChange={onIndustryChange} placeholder={t("chuaChon")} aria-label={t("nganh")}
              options={catalogSelectOptions(leadOptions.industries, customer.industryId, t("chuaChon"))} />
          </Row>
          <Row label={t("nguonLead")} cellClass={ownerColor}>
            <CustomSelect value={leadSourceId} onChange={onSourceChange} placeholder={t("chuaGan")}
              options={[{ value: "", label: t("chuaGan") }, ...sourceSelectOptions(t, leadOptions, leadSourceId)]} />
          </Row>
          <Row label={t("email")} cellClass={ghostClass}>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} onBlur={onEmailBlur}
              placeholder={t("emailExampleCom")} className="h-9 text-[13px]" />
          </Row>
          <Row label={t("phone")} cellClass={ghostClass}>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} onBlur={onPhoneBlur}
              placeholder={"090-xxx-xxxx"} className="h-9 text-[13px]" />
          </Row>
          <Row label={t("company")} cellClass={ghostClass}>
            <Input value={company} onChange={(e) => setCompany(e.target.value)} onBlur={onCompanyBlur} className="h-9 text-[13px]" />
          </Row>
          <Row label={t("phapNhanKyHD")} cellClass={ghostInputClass}>
            {/* Ô trống → chữ mờ là tên công ty + nút "Dùng tên công ty" (OGS-128); không tự điền. */}
            <Input ref={legalEntityRef} value={legalEntity} onChange={(e) => setLegalEntity(e.target.value)} onBlur={(e) => saveLegalEntity(e.target.value)}
              placeholder={company.trim() || t("phapNhanPlaceholder")} aria-label={t("phapNhanKyHD")} maxLength={300} className="h-9 text-[13px]" />
            {!legalEntity.trim() && company.trim() && (
              <button type="button" onClick={fillLegalEntityFromCompany} title={t("dungTenCongTyHint")}
                className="mt-0.5 rounded px-2 text-[12px] font-medium text-blue-600 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400">
                {t("dungTenCongTy")}
              </button>
            )}
          </Row>
          <Row label={t("owner")} cellClass={ownerColor}>
            {/* Đổi người phụ trách cần "Sửa khách hàng của người khác" (kể cả với khách của mình). */}
            <CustomSelect id={ownerSelectId} value={ownerId} onChange={onOwnerChange} placeholder={t("chuaGan")} disabled={!can.reassign}
              options={[{ value: "", label: t("chuaGan"), leading: <EmptyOptionAvatar /> }, ...withCurrentPerson(members, customer.owner).map((m) => personOption(m))]} />
          </Row>
          <Row label={t("address")} cellClass={ghostClass}>
            <Input value={address} onChange={(e) => setAddress(e.target.value)} onBlur={onAddressBlur}
              placeholder={t("address2")} className="h-9 text-[13px]" />
          </Row>
          <Row label={t("tags")} cellClass={ghostClass}>
            <Input value={tags} onChange={(e) => setTags(e.target.value)} onBlur={onTagsBlur}
              placeholder={t("vipEnterprise")} className="h-9 text-[13px]" />
          </Row>
        </div>
      </Section>

      {/* === Card 3: Custom fields === */}
      {fieldsLoaded && customFields.length > 0 && (
        <Section title={t("customFields")}>
          <div className="space-y-0.5">
            {customFields.map((field) => {
              const val = fieldValues[field.id] ?? "";
              const opts = field.options ? JSON.parse(field.options) as string[] : [];
              const isTextarea = field.type === "TEXTAREA";
              return (
                <Row key={field.id} label={field.name} cellClass={ghostClass}>
                  {field.type === "SELECT" ? (
                    <CustomSelect value={val} onChange={(v) => saveCustomField(field.id, v)}
                      placeholder={t("none")}
                      options={[{ value: "", label: t("none") }, ...opts.map((o) => ({ value: o, label: o }))]} />
                  ) : isTextarea ? (
                    <textarea value={val}
                      onChange={(e) => setFieldValues({ ...fieldValues, [field.id]: e.target.value })}
                      onBlur={(e) => saveCustomField(field.id, e.target.value)}
                      rows={2}
                      className="w-full rounded-md border border-slate-200 px-3 py-1.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400 resize-none" />
                  ) : field.type === "CHECKBOX" ? (
                    <input type="checkbox" checked={val === "true"}
                      onChange={(e) => saveCustomField(field.id, e.target.checked ? "true" : "false")}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600" />
                  ) : (
                    <Input type={field.type === "NUMBER" ? "number" : field.type === "DATE" ? "date" : "text"}
                      value={val}
                      onChange={(e) => setFieldValues({ ...fieldValues, [field.id]: e.target.value })}
                      onBlur={(e) => saveCustomField(field.id, e.target.value)}
                      className="h-9 text-[13px]" />
                  )}
                </Row>
              );
            })}
          </div>
        </Section>
      )}

      {/* === Card 4: Stats === */}
      <Section title={t("stats")}>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
            <div className="text-[10px] font-medium text-slate-400 uppercase">{t("deals")}</div>
            <div className="mt-0.5 text-[16px] font-bold text-blue-600">{customer._count.deals}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
            <div className="text-[10px] font-medium text-slate-400 uppercase">{t("created")}</div>
            <div className="mt-0.5 text-[13px] font-semibold text-slate-800">{formatDate(customer.createdAt, locale)}</div>
          </div>
        </div>
      </Section>

      </fieldset>

      {/* === Danger zone === */}
      {can.delete && <Section>
        <button onClick={handleDelete}
          className="flex items-center gap-2 text-[12px] font-medium text-red-600 hover:text-red-700">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2" /></svg>
          {t("deleteThisCustomer")}
        </button>
      </Section>}
    </div>
  );
}

// ========== Thêm khách (OGS-57) ==========
// Mã tự cấp khi lưu (CUS###, không sửa); Ngành / Nguồn / Trạng thái chọn từ danh mục (chỉ mục đang dùng); Trạng thái mặc
// định Pitching (OGS-93: bỏ ô Mã cũ). Tên trùng khách đã có (bỏ khoảng trắng thừa, không phân biệt hoa thường) → báo ngay dưới
// ô Tên, không lưu — server kiểm lại trong transaction.
const FORM_INPUT = "mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-[13px] focus:outline-none focus:ring-2 focus:ring-blue-400";

export function CreateCustomerModal({ members, spaceId, leadOptions, customers, onClose, onSuccess }: {
  members: Member[];
  spaceId: string;
  leadOptions: LeadOptions;
  /** Khách đang có của space — báo trùng tên ngay khi gõ. */
  customers: readonly { id: string; code?: string | null; name: string }[];
  onClose: () => void;
  /** Lưu xong → mở hồ sơ khách mới. */
  onSuccess: (customerId: string) => void;
}) {
  const t = useTranslations("components.spaces.customerList");
  const tlCrm = useTranslations("common.crmLabels");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [company, setCompany] = useState("");
  const [tags, setTags] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [leadSourceId, setLeadSourceId] = useState("");
  const [industryId, setIndustryId] = useState("");
  const [profileStatusId, setProfileStatusId] = useState(() => defaultProfileStatusId(leadOptions.profileStatuses) ?? "");
  const [serverNameError, setServerNameError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const localDup = useMemo(() => findDuplicateName(name, customers.map((c) => ({ id: c.id, code: c.code ?? null, name: c.name }))), [name, customers]);
  const nameError = localDup ? tlCrm("daCoKhachTen", { name: `${localDup.code ? `${localDup.code} – ` : ""}${localDup.name.trim()}` }) : serverNameError;
  const statusOptions = withStatusDots(catalogSelectOptions(leadOptions.profileStatuses, null, leadOptions.profileStatuses.length ? null : t("chuaCo")), leadOptions.profileStatuses);
  // OGS-59: tạo mới chọn luôn Active mà thiếu pháp nhân / PIC / đầu mối chính → báo dưới ô Trạng thái.
  const [createStatusError, setCreateStatusError] = useState<string | null>(null);
  // OGS-128: chọn trạng thái có điều kiện bắt buộc (Active) → hiện ngay dưới Trạng thái ô Pháp nhân ký HĐ + nhóm Đầu mối chính.
  // OGS-169: Sign off cũng là Đang hoạt động (ACTIVE) → cùng điều kiện như Active.
  const chosenStatusName = leadOptions.profileStatuses.find((s) => s.id === profileStatusId)?.name ?? null;
  const needsActiveFields = !!chosenStatusName && statusFromLegacyName(chosenStatusName) === "ACTIVE";
  // OGS-169: chọn Cancel (Đã hủy) khi tạo → bắt buộc lý do hủy.
  const [cancelReason, setCancelReason] = useState("");
  const [cancelError, setCancelError] = useState<string | null>(null);
  const cancel = legacyFormCancelReason({ currentStatus: null, chosenName: chosenStatusName, reason: cancelReason });
  const [legalEntity, setLegalEntity] = useState("");
  const [contact, setContact] = useState({ fullName: "", title: "", phone: "", email: "" });
  const [contactErrors, setContactErrors] = useState<Partial<Record<"fullName" | "email" | "phone", string>>>({});
  const contactFilled = Object.values(contact).some((v) => v.trim());
  const createMissing = createStatusError ? missingCodesFromActiveBlockedMessage(createStatusError) : [];
  // Ô trong nhóm bên dưới còn thiếu (đã nhập lại thì thôi tô đỏ).
  const legalEntityMissing = createMissing.includes("legalEntity") && !legalEntity.trim();
  const contactMissing = createMissing.includes("primaryContact") && !contact.fullName.trim();
  const belowMissingCount = createMissing.filter((c) => c === "legalEntity" || c === "primaryContact").length;
  const setContactField = (k: keyof typeof contact, v: string) => {
    setContact((prev) => ({ ...prev, [k]: v }));
    if (k !== "title") setContactErrors((prev) => ({ ...prev, [k]: undefined }));
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || nameError) return;
    if (cancel.missing) return setCancelError(t("nhapLyDoHuy"));
    // Đầu mối chính chỉ gửi khi đang ở trạng thái cần (ô đang hiện) và có nhập; kiểm dạng email / SĐT như form Đầu mối.
    const sendContact = needsActiveFields && contactFilled;
    if (sendContact) {
      const errors = contactFieldErrors(contact);
      setContactErrors(errors);
      if (Object.keys(errors).length > 0) return;
    }
    setSaving(true);
    try {
      const created = await createCustomer({
        name: name.trim(), email: email || undefined, phone: phone || undefined, company: company || undefined, tags: tags || undefined,
        ownerId: ownerId || undefined, leadSourceId: leadSourceId || undefined, industryId: industryId || undefined,
        profileStatusId: profileStatusId || undefined, spaceId,
        legalEntity: needsActiveFields && legalEntity.trim() ? legalEntity.trim() : undefined,
        primaryContact: sendContact ? contact : undefined,
        cancelReason: cancel.value,
      });
      toast.success(t("daThemKhachHang", { value: created.code ?? "" }).trim());
      onSuccess(created.id);
    } catch (err) {
      const source = actionErrorSource(err);
      const msg = actionErrorMessage(err, t("khongThemDuocKhachHang"));
      if (source.startsWith("Đã có khách tên này")) setServerNameError(msg);
      else if (isActiveBlockedMessage(source)) setCreateStatusError(msg);
      else if (source === CLIENT_STATUS_MSG.cancelReasonRequired || source === CLIENT_STATUS_MSG.cancelReasonTooLong) setCancelError(msg);
      else toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 className="text-[16px] font-bold text-slate-900">{t("themKhachHang")}</h2>
          <button type="button" onClick={onClose} aria-label={t("dong")} className="rounded p-1 text-slate-400 hover:bg-slate-100">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
          </button>
        </div>
        <div className="max-h-[70vh] space-y-4 overflow-y-auto px-6 py-5">
          <div>
            <label htmlFor="cc-name" className="text-[13px] font-medium text-slate-700">{t("tenKhachHang")} <span className="text-red-500">*</span></label>
            <input id="cc-name" value={name} onChange={(e) => { setName(e.target.value); setServerNameError(null); }} required autoFocus maxLength={200}
              aria-invalid={!!nameError} aria-describedby={nameError ? "cc-name-error" : undefined}
              className={`mt-1 w-full rounded-md border px-3 py-2 text-[14px] focus:outline-none focus:ring-2 ${nameError ? "border-red-400 focus:ring-red-300" : "border-slate-200 focus:ring-blue-400"}`} />
            {nameError && <p id="cc-name-error" role="alert" className="mt-1 text-[12px] text-red-600">{nameError}</p>}
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="cc-code" className="text-[13px] font-medium text-slate-700">{t("maKhachHang")}</label>
              <input id="cc-code" value={t("tuCapKhiLuu")} disabled readOnly
                className="mt-1 w-full cursor-not-allowed rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-[13px] text-slate-500" />
            </div>
            <div>
              <span className="text-[13px] font-medium text-slate-700">{t("trangThai")} <span className="text-red-500">*</span></span>
              <div className="mt-1"><CustomSelect value={profileStatusId} onChange={(v) => { setProfileStatusId(v); setCreateStatusError(null); }} placeholder={t("chonTrangThai")} aria-label={t("trangThaiHoSo")} options={statusOptions} /></div>
              {createStatusError && !needsActiveFields && <p role="alert" className="mt-1 text-[12px] text-red-600">{createStatusError}</p>}
            </div>
            {cancel.show && (
              <div className="col-span-2">
                <CancelReasonField id="cc-cancel-reason" value={cancelReason} onChange={(v) => { setCancelReason(v); setCancelError(null); }} error={cancelError}
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-[14px] focus:outline-none focus:ring-2 focus:ring-blue-400" />
              </div>
            )}
            {needsActiveFields && (
              <fieldset className="col-span-2 space-y-3 rounded-md border border-slate-200 bg-slate-50 p-3">
                <legend className="px-1 text-[12px] font-semibold text-slate-600">{t("canChoTrangThaiActive")}</legend>
                {createStatusError && (
                  <div role="alert" className="text-[12px] text-red-600">
                    <p>{createStatusError}</p>
                    {belowMissingCount > 0 && <p className="font-semibold">{t("dienOBenDuoiDeLuuActive", { count: belowMissingCount })}</p>}
                    {createMissing.includes("owner") && <p className="font-semibold">{t("chonPicDeLuuActive")}</p>}
                  </div>
                )}
                <div>
                  <label htmlFor="cc-legal-entity" className="text-[13px] font-medium text-slate-700">{t("phapNhanKyHD")} <span className="text-red-500">*</span></label>
                  <input id="cc-legal-entity" value={legalEntity} onChange={(e) => setLegalEntity(e.target.value)} maxLength={300}
                    placeholder={company.trim() || t("phapNhanPlaceholder")} aria-invalid={legalEntityMissing}
                    className={`${FORM_INPUT} bg-white ${legalEntityMissing ? "border-red-400" : ""}`} />
                  {!legalEntity.trim() && company.trim() && (
                    <button type="button" onClick={() => setLegalEntity(company.trim())} title={t("dungTenCongTyHint")}
                      className="mt-1 text-[12px] font-medium text-blue-600 hover:underline">
                      {t("dungTenCongTy")}
                    </button>
                  )}
                </div>
                <div>
                  <p className="text-[13px] font-medium text-slate-700">{t("dauMoiChinh")} <span className="text-red-500">*</span></p>
                  <div className="mt-1 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="cc-contact-name" className="text-[12px] text-slate-600">{t("hoTen")} <span className="text-red-500">*</span></label>
                      <input id="cc-contact-name" value={contact.fullName} onChange={(e) => setContactField("fullName", e.target.value)} maxLength={200}
                        aria-invalid={contactMissing || !!contactErrors.fullName} aria-describedby={contactErrors.fullName ? "cc-contact-name-error" : undefined}
                        className={`${FORM_INPUT} bg-white ${contactMissing || contactErrors.fullName ? "border-red-400" : ""}`} />
                      {contactErrors.fullName && <p id="cc-contact-name-error" className="mt-1 text-[12px] text-red-600">{contactErrors.fullName}</p>}
                    </div>
                    <div>
                      <label htmlFor="cc-contact-title" className="text-[12px] text-slate-600">{t("chucVu")}</label>
                      <input id="cc-contact-title" value={contact.title} onChange={(e) => setContactField("title", e.target.value)} maxLength={200}
                        className={`${FORM_INPUT} bg-white`} />
                    </div>
                    <div>
                      <label htmlFor="cc-contact-phone" className="text-[12px] text-slate-600">{t("soDienThoai")}</label>
                      <input id="cc-contact-phone" type="tel" value={contact.phone} onChange={(e) => setContactField("phone", e.target.value)} maxLength={50}
                        aria-invalid={!!contactErrors.phone} aria-describedby={contactErrors.phone ? "cc-contact-phone-error" : undefined}
                        className={`${FORM_INPUT} bg-white ${contactErrors.phone ? "border-red-400" : ""}`} />
                      {contactErrors.phone && <p id="cc-contact-phone-error" className="mt-1 text-[12px] text-red-600">{contactErrors.phone}</p>}
                    </div>
                    <div>
                      <label htmlFor="cc-contact-email" className="text-[12px] text-slate-600">{t("email")}</label>
                      <input id="cc-contact-email" type="email" value={contact.email} onChange={(e) => setContactField("email", e.target.value)} maxLength={200}
                        aria-invalid={!!contactErrors.email} aria-describedby={contactErrors.email ? "cc-contact-email-error" : undefined}
                        className={`${FORM_INPUT} bg-white ${contactErrors.email ? "border-red-400" : ""}`} />
                      {contactErrors.email && <p id="cc-contact-email-error" className="mt-1 text-[12px] text-red-600">{contactErrors.email}</p>}
                    </div>
                  </div>
                </div>
              </fieldset>
            )}
            <div>
              <span className="text-[13px] font-medium text-slate-700">{t("nganh")}</span>
              <div className="mt-1"><CustomSelect value={industryId} onChange={setIndustryId} placeholder={t("chonNganh")} aria-label={t("nganh")} options={catalogSelectOptions(leadOptions.industries, null, t("chuaChon"))} /></div>
            </div>
            <div>
              <span className="text-[13px] font-medium text-slate-700">{t("nguon")}</span>
              <div className="mt-1"><CustomSelect value={leadSourceId} onChange={setLeadSourceId} placeholder={t("chonNguon")} aria-label={t("nguonLead")} options={[{ value: "", label: t("chuaGan") }, ...sourceSelectOptions(t, leadOptions, "")]} /></div>
            </div>
            <div>
              <span className="text-[13px] font-medium text-slate-700">{t("picNoiBo")}</span>
              <div className="mt-1"><CustomSelect value={ownerId} onChange={setOwnerId} placeholder={t("chonNguoiPhuTrach")} aria-label={t("nguoiPhuTrach")} options={[{ value: "", label: t("chuaGan"), leading: <EmptyOptionAvatar /> }, ...members.map((m) => personOption(m))]} /></div>
            </div>
            <div>
              <label htmlFor="cc-phone" className="text-[13px] font-medium text-slate-700">{t("soDienThoai")}</label>
              <input id="cc-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={50} className={FORM_INPUT} />
            </div>
            <div>
              <label htmlFor="cc-email" className="text-[13px] font-medium text-slate-700">{t("email")}</label>
              <input id="cc-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} className={FORM_INPUT} />
            </div>
            <div className="col-span-2">
              <label htmlFor="cc-company" className="text-[13px] font-medium text-slate-700">{t("congTy")}</label>
              <input id="cc-company" value={company} onChange={(e) => setCompany(e.target.value)} maxLength={200} className={FORM_INPUT} />
            </div>
          </div>
          <div>
            <label htmlFor="cc-tags" className="text-[13px] font-medium text-slate-700">{t("tags")}</label>
            <input id="cc-tags" value={tags} onChange={(e) => setTags(e.target.value)} placeholder={t("vipEnterprise")} maxLength={500} className={FORM_INPUT} />
          </div>
        </div>
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-100">
          <button type="button" onClick={onClose} className="rounded-md px-4 py-2 text-[13px] font-medium text-slate-600 hover:bg-slate-100">{t("huy")}</button>
          <button type="submit" disabled={saving || !name.trim() || !!nameError}
            className="rounded-md bg-blue-600 px-5 py-2 text-[13px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
            {saving ? t("dangLuu") : t("themKhach")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
