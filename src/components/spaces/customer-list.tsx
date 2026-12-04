"use client";

import { useState, useEffect, useMemo } from "react";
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
import type { CustomerListMetric } from "@/actions/crm-customer-metrics";
import { CustomerListTable, type CustomerListCustomField, type CustomerSelection, type CustomerSheetConfig } from "@/components/sales/customer/customer-list-table";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import type { LeadOptions } from "@/actions/crm-leads";
import type { CustomerPageCrmLookups } from "@/actions/crm-customer-stages";
import { exportCustomers, type CustomerExcelMeta } from "@/actions/crm-customer-excel";
import { CustomerImportDialog } from "@/components/crm/customer-import-dialog";
import { downloadXlsx, exportFileName } from "@/components/crm/customer-excel-client";
import { customerCan, type CustomerCan } from "@/lib/crm/customer-permissions";
import type { SpacePermission } from "@/lib/space-permissions";
import { withCurrentPerson } from "@/lib/system-users";
import { customerListTabOf, filterByCustomerListTab, parseCustomerListTab, type CustomerListTab } from "@/lib/crm/customer-profile";
import { CustomerPageTabs } from "@/components/crm/customer-page-tabs";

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

interface Customer {
  id: string; name: string; email: string | null; phone: string | null;
  company: string | null; address: string | null; notes: string | null;
  tags: string | null; createdAt: Date;
  owner: { id: string; name: string } | null;
  _count: { deals: number };
  code?: string | null;
  leadSource?: { id: string; name: string; color: string } | null;
  // Hồ sơ khách — cột ẩn / hiện ở danh sách (EXC-1477).
  contactType?: string | null;
  country?: string | null;
  province?: string | null;
  startDate?: Date | string | null;
  referrer?: { id: string; name: string } | null;
  strengths?: string | null;
  weaknesses?: string | null;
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

// Chữ chép đúng AC5 của spec EXC-2178.
const B2B_EMPTY_TEXT = "Chưa có contact B2B — đổi Loại liên hệ trong hồ sơ khách sang B2B";

const EMPTY_LEAD_OPTIONS: LeadOptions = { sources: [], products: [], stages: [], customerGroups: [] };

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

export function CustomerList({ customers, members, spaceId, metrics = {}, showSales = false, today, initialQuery, leadOptions = EMPTY_LEAD_OPTIONS, customFields = [], fieldValues = {}, excelMeta = null, spaceKey = "", can, picPeople, canKanban = false, crmLookups = null }: {
  customers: Customer[];
  members: Member[];
  /** Người trong ô lọc PIC (thành viên + người đã rời space còn phụ trách khách, không bot / admin). */
  picPeople?: Member[];
  spaceId: string;
  /** Chỉ số theo khách (getCustomerListMetrics: deal mở, tương tác gần nhất) — rỗng nếu không đọc được. */
  metrics?: Record<string, CustomerListMetric>;
  /** Người xem thấy chỉ số deal — false: ẩn cột Deal mở. */
  showSales?: boolean;
  /** "YYYY-MM-DD" hôm nay giờ VN. */
  today: string;
  /** `tab` = tab đang mở trên đường dẫn (?tab=b2b) — EXC-2178; `view` = kiểu xem (?view=list|sheet) — EXC-2191. */
  initialQuery?: { f?: string; sort?: string; tab?: string; view?: string };
  /** Nguồn lead + nhóm khách — cột, bộ lọc, form khách. */
  leadOptions?: LeadOptions;
  /** Trường tuỳ chỉnh của khách + giá trị theo khách (customerId → fieldId → giá trị) — cột ẩn / hiện. */
  customFields?: CustomerListCustomField[];
  fieldValues?: Record<string, Record<string, string>>;
  /** Quyền + danh mục Import / Export Excel; null = ẩn nút. */
  excelMeta?: CustomerExcelMeta | null;
  spaceKey?: string;
  can: CustomerListPermissions;
  /** Người xem dùng được Kanban (EXC-2191) — có thì nhóm nút kiểu xem có "Kanban". */
  canKanban?: boolean;
  /** Stage + Product line cho cột Sheet (EXC-2191); null = ẩn cột Stage, Product line chỉ xem. */
  crmLookups?: CustomerPageCrmLookups | null;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  // EXC-2178: tab Khách hàng (mọi contact không phải B2B, gồm Cơ thủ) | B2B — tìm kiếm / lọc chạy trong tab đang mở.
  const [tab, setTab] = useState<CustomerListTab>(() => parseCustomerListTab(initialQuery?.tab));
  // EXC-2194 (spec G1): khách vừa đổi Loại liên hệ trên Sheet sang tab kia vẫn ở chỗ cũ tới khi chuyển tab / tải lại,
  // để người đang dán / kéo điền không bị nhảy dòng.
  const [movedIds, setMovedIds] = useState<ReadonlySet<string>>(() => new Set());
  const tabCustomers = useMemo(
    () => (movedIds.size === 0 ? filterByCustomerListTab(customers, tab) : customers.filter((c) => customerListTabOf(c.contactType) === tab || movedIds.has(c.id))),
    [customers, tab, movedIds],
  );
  const tabCounts = useMemo(() => {
    const counts: Record<CustomerListTab, number> = { customer: 0, b2b: 0 };
    for (const c of customers) counts[customerListTabOf(c.contactType)]++;
    return counts;
  }, [customers]);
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

  // Giữ tab trên đường dẫn (tải lại / quay lại vẫn đúng tab); đổi tab thì bỏ chọn để không xoá nhầm khách của tab kia.
  function switchTab(next: CustomerListTab) {
    if (next === tab) return;
    setTab(next);
    setSelected(new Set());
    setMovedIds(new Set());
    const url = new URL(window.location.href);
    if (next === "b2b") url.searchParams.set("tab", next);
    else url.searchParams.delete("tab");
    window.history.replaceState(null, "", url);
  }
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
      onTabMoved: (ids) => setMovedIds((prev) => new Set([...prev, ...ids])),
    }),
    [members, leadOptions, crmLookups, can, router],
  );

  async function handleBulkDelete() {
    setBulkDeleting(true);
    try {
      const result = await deleteCustomers(spaceId, [...selected]);
      setConfirmBulk(false);
      setSelected(new Set(result.skipped.map((s) => s.id).filter((id) => selected.has(id))));
      if (result.deleted > 0) toast.success(`Đã xoá ${result.deleted} khách hàng`);
      if (result.skipped.length > 0) {
        const lines = result.skipped.slice(0, 5).map((s) => `${s.name}: ${s.reason}`);
        if (result.skipped.length > 5) lines.push(`… và ${result.skipped.length - 5} khách khác`);
        toast.warning(`${result.skipped.length} khách không xoá được (vẫn đang được chọn)`, { description: lines.join(" · "), duration: 10000 });
      }
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không xoá được khách hàng"));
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
      toast.success(`Đã xuất ${data.rows.length} khách`);
      if (data.truncated) toast.warning("Chỉ xuất 20.000 khách đầu — hãy thu hẹp bộ lọc");
    } catch (err) {
      toast.error(actionErrorMessage(err, "Xuất Excel không thành công"));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-3">
      {/* Tab Khách hàng | B2B (EXC-2178) */}
      <CustomerPageTabs active={tab} counts={tabCounts} onListTab={switchTab} />

      {/* Header */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-[260px]">
          <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" />
          </svg>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm tên, SĐT, email, công ty…" aria-label="Tìm khách hàng"
            className="h-8 w-full rounded-md border border-slate-200 pl-8 pr-3 text-[12px] focus:outline-none focus:ring-1 focus:ring-blue-400" />
        </div>
        <div className="flex-1" />
        {excelMeta?.canImport && (
          <button onClick={() => setShowImport(true)}
            className="flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-[12px] font-semibold text-slate-700 hover:bg-slate-50">
            Import Excel
          </button>
        )}
        {excelMeta?.canExport && (
          <button onClick={handleExport} disabled={exporting}
            className="flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-[12px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            {exporting ? "Đang xuất…" : "Export Excel"}
          </button>
        )}
        {can.create && <button onClick={() => setShowCreate(true)}
          className="flex h-8 items-center gap-1.5 rounded-md bg-blue-600 px-3 text-[12px] font-semibold text-white hover:bg-blue-700">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M8 3v10M3 8h10" /></svg>
          Thêm khách hàng
        </button>}
      </div>

      {/* Thanh thao tác hàng loạt — hiện khi đã chọn khách */}
      {selected.size > 0 && (
        <div role="region" aria-label="Thao tác với khách đã chọn"
          className="sticky top-0 z-10 flex flex-wrap items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2">
          <span className="text-[12px] font-semibold text-blue-800">Đã chọn {selected.size} khách</span>
          <button type="button" onClick={() => setSelected(new Set())} className="text-[12px] font-medium text-blue-700 hover:underline">Bỏ chọn</button>
          <div className="flex-1" />
          <button type="button" onClick={() => setConfirmBulk(true)}
            className="flex h-8 items-center gap-1.5 rounded-md bg-red-600 px-3 text-[12px] font-semibold text-white hover:bg-red-700">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2" /></svg>
            Xoá {selected.size} khách
          </button>
        </div>
      )}

      {/* Bảng khách + chỉ số bán hàng + lọc nhanh */}
      <CustomerListTable
        spaceId={spaceId}
        customers={tabCustomers}
        emptyText={tab === "b2b" ? B2B_EMPTY_TEXT : undefined}
        metrics={metrics}
        showSales={showSales}
        today={today}
        search={search}
        initialQuery={initialQuery}
        leadOptions={leadOptions}
        customFields={customFields}
        fieldValues={fieldValues}
        members={members}
        picPeople={picPeople}
        meId={can.meId}
        onVisibleChange={setVisibleIds}
        selection={selection}
        sheet={sheet}
        canKanban={canKanban}
        onOpen={(id) => openPanel(id)}
      />

      {/* Side Panel — mở ở chế độ xem nhanh; có quyền sửa thì bấm "Sửa" để ra form cũ */}
      <SidePanel open={!!panelCustomer} onClose={() => openPanel(null)} title={panelCustomer?.name ?? "Khách hàng"}
        headerExtra={panelCustomer ? (
          <>
            {panelCan?.edit && (panelEditing ? (
              <button type="button" onClick={() => setPanelEditing(false)}
                className="flex h-7 items-center rounded-md border border-slate-200 bg-white px-2.5 text-[12px] font-semibold text-slate-700 hover:bg-slate-50">
                Xong
              </button>
            ) : (
              <button type="button" onClick={() => setPanelEditing(true)}
                className="flex h-7 items-center gap-1 rounded-md bg-blue-600 px-2.5 text-[12px] font-semibold text-white hover:bg-blue-700">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" /></svg>
                Sửa
              </button>
            ))}
            <Link href={`/spaces/${spaceId}/customers/${panelCustomer.id}`} className="whitespace-nowrap text-[12px] font-medium text-blue-600 hover:underline">Mở trang khách hàng →</Link>
          </>
        ) : undefined}>
        {panelCustomer && panelCan && (
          panelEditing && panelCan.edit ? (
            <CustomerPanelContent key={panelCustomer.id} customer={panelCustomer} members={members} spaceId={spaceId} leadOptions={leadOptions}
              can={panelCan} />
          ) : (
            <CustomerQuickView key={panelCustomer.id} customer={panelCustomer} />
          )
        )}
      </SidePanel>

      {/* Create Modal */}
      {showCreate && can.create && <CreateCustomerModal members={members} spaceId={spaceId} leadOptions={leadOptions} onClose={() => setShowCreate(false)} onSuccess={() => { setShowCreate(false); router.refresh(); }} />}
      {showImport && excelMeta && <CustomerImportDialog spaceId={spaceId} meta={excelMeta} onClose={() => setShowImport(false)} />}
      <ConfirmDialog
        open={confirmBulk}
        variant="danger"
        title={`Xoá ${selected.size} khách hàng?`}
        description="Khách bị xoá kèm hoạt động, bình luận, lịch sử thay đổi; deal của khách được giữ lại (bỏ liên kết khách). Khách bạn không có quyền xoá sẽ được bỏ qua. Không hoàn tác được."
        confirmLabel={`Xoá ${selected.size} khách`}
        cancelLabel="Huỷ"
        busy={bulkDeleting}
        busyLabel="Đang xoá…"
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

function CustomerQuickView({ customer }: { customer: Customer }) {
  const phone = customer.phone?.trim();
  const email = customer.email?.trim();
  return (
    <div className="bg-white p-4">
      <div className="px-1 pb-3">
        <div className="break-words text-[18px] font-bold text-slate-900">{customer.name}</div>
      </div>
      <dl className="m-0 border-t border-slate-200/70 px-1 pt-2">
        <ViewRow label="Mã KH">{customer.code?.trim() ? <span className="font-mono">{customer.code}</span> : EMPTY_VALUE}</ViewRow>
        <ViewRow label="Số điện thoại">
          {phone ? (
            <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} title="Gọi điện" className="font-medium text-blue-700 hover:underline">{phone}</a>
          ) : EMPTY_VALUE}
        </ViewRow>
        <ViewRow label="Email">
          {email ? <a href={`mailto:${email}`} className="text-blue-700 hover:underline">{email}</a> : EMPTY_VALUE}
        </ViewRow>
        <ViewRow label="Công ty">{textOrDash(customer.company)}</ViewRow>
        <ViewRow label="Địa chỉ">{textOrDash(customer.address)}</ViewRow>
        <ViewRow label="Người phụ trách">{textOrDash(customer.owner?.name)}</ViewRow>
        <ViewRow label="Nguồn lead">{textOrDash(customer.leadSource?.name)}</ViewRow>
        <ViewRow label="Ghi chú">
          {customer.notes?.trim() ? <span className="whitespace-pre-wrap">{customer.notes}</span> : EMPTY_VALUE}
        </ViewRow>
      </dl>
    </div>
  );
}

// ========== Customer Panel ==========
interface CustomFieldDef { id: string; name: string; type: string; options: string | null }
interface CustomFieldVal { customField: CustomFieldDef; value: string }

function sourceSelectOptions(options: LeadOptions, current: string) {
  return options.sources
    .filter((s) => s.active || s.id === current)
    .map((s) => ({ value: s.id, label: s.active ? s.name : `${s.name} (ngừng dùng)` }));
}

function CustomerPanelContent({ customer, members, spaceId, leadOptions, can }: { customer: Customer; members: Member[]; spaceId: string; leadOptions: LeadOptions; can: PanelCan }) {
  const router = useRouter();
  // Khách của người khác (có quyền sửa khách của mình) → nói rõ lý do; không có quyền sửa nào → câu cũ.
  const readOnlyNote = can.editOwnKey
    ? "Chỉ xem — khách của người khác (cần quyền “Sửa khách hàng của người khác”)."
    : "Chỉ xem — cần quyền “Sửa khách hàng” để chỉnh sửa.";
  const [name, setName] = useState(customer.name);
  const [email, setEmail] = useState(customer.email ?? "");
  const [phone, setPhone] = useState(customer.phone ?? "");
  const [company, setCompany] = useState(customer.company ?? "");
  const [address, setAddress] = useState(customer.address ?? "");
  const [tags, setTags] = useState(customer.tags ?? "");
  const [ownerId, setOwnerId] = useState(customer.owner?.id ?? "");
  const [notes, setNotes] = useState(customer.notes ?? "");
  const [leadSourceId, setLeadSourceId] = useState(customer.leadSource?.id ?? "");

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
      toast.error(actionErrorMessage(err, "Failed to load custom fields"));
      // Still mark loaded so the panel renders the rest instead of hanging.
      setFieldsLoaded(true);
    });
  }, [spaceId, customer.id]);

  // Auto-save
  async function autoSave(patch: Record<string, unknown>) {
    try { await updateCustomer(customer.id, patch); router.refresh(); }
    catch (err) { toast.error(actionErrorMessage(err, "Failed")); }
  }
  const onNameBlur   = () => { if (name !== customer.name) autoSave({ name }); };
  const onEmailBlur  = () => autoSave({ email: email || null });
  const onPhoneBlur  = () => autoSave({ phone: phone || null });
  const onCompanyBlur = () => autoSave({ company: company || null });
  const onAddressBlur = () => autoSave({ address: address || null });
  const onTagsBlur    = () => autoSave({ tags: tags || null });
  const onNotesBlur   = () => autoSave({ notes: notes || null });
  const onOwnerChange = (v: string) => { setOwnerId(v); autoSave({ ownerId: v || null }); };
  const onSourceChange = (v: string) => { setLeadSourceId(v); autoSave({ leadSourceId: v || null }); };

  // Auto-save custom field on change
  async function saveCustomField(fieldId: string, value: string) {
    setFieldValues((prev) => ({ ...prev, [fieldId]: value }));
    try { await setCustomerFieldValue(customer.id, fieldId, value); router.refresh(); }
    catch { toast.error("Failed"); }
  }

  async function handleDelete() {
    if (!confirm(`Delete customer "${customer.name}"? All deals will be unlinked.`)) return;
    try { await deleteCustomer(customer.id); toast.success("Deleted"); router.refresh(); }
    catch { toast.error("Failed"); }
  }

  return (
    <div className="bg-white p-4 space-y-1">
      {!can.edit && <p className="px-1 text-[12px] text-slate-500">{readOnlyNote}</p>}
      {/* Không sửa được khách này (thiếu quyền / khách của người khác) → fieldset disabled khoá mọi ô, không tự lưu. */}
      <fieldset disabled={!can.edit} className="m-0 min-w-0 space-y-1 border-0 p-0">
      {/* === Card 1: Name + Notes === */}
      <Section>
        <input value={name} onChange={(e) => setName(e.target.value)} onBlur={onNameBlur}
          className="w-full text-[18px] font-bold text-slate-900 border-0 p-0 bg-transparent focus:outline-none focus:ring-0" />
        <div className="pt-3">
          <Label className="block mb-1.5 text-[12px] font-semibold text-slate-700">Notes</Label>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={onNotesBlur} rows={3}
            placeholder="Add notes..."
            className="w-full rounded-md border border-slate-200 px-3 py-2 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400 resize-none" />
        </div>
      </Section>

      {/* === Card 2: Details === */}
      <Section title="Details">
        <div className="space-y-0.5">
          {customer.code && (
            <Row label="Mã KH" cellClass="">
              <span className="px-2 font-mono text-[13px] text-slate-700">{customer.code}</span>
            </Row>
          )}
          <Row label="Nguồn lead" cellClass={ownerColor}>
            <CustomSelect value={leadSourceId} onChange={onSourceChange} placeholder="Chưa gán"
              options={[{ value: "", label: "Chưa gán" }, ...sourceSelectOptions(leadOptions, leadSourceId)]} />
          </Row>
          <Row label="Email" cellClass={ghostClass}>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} onBlur={onEmailBlur}
              placeholder="email@example.com" className="h-9 text-[13px]" />
          </Row>
          <Row label="Phone" cellClass={ghostClass}>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} onBlur={onPhoneBlur}
              placeholder="090-xxx-xxxx" className="h-9 text-[13px]" />
          </Row>
          <Row label="Company" cellClass={ghostClass}>
            <Input value={company} onChange={(e) => setCompany(e.target.value)} onBlur={onCompanyBlur} className="h-9 text-[13px]" />
          </Row>
          <Row label="Owner" cellClass={ownerColor}>
            {/* Đổi người phụ trách cần "Sửa khách hàng của người khác" (kể cả với khách của mình). */}
            <CustomSelect value={ownerId} onChange={onOwnerChange} placeholder="Unassigned" disabled={!can.reassign}
              options={[{ value: "", label: "Unassigned", leading: <EmptyOptionAvatar /> }, ...withCurrentPerson(members, customer.owner).map((m) => personOption(m))]} />
          </Row>
          <Row label="Address" cellClass={ghostClass}>
            <Input value={address} onChange={(e) => setAddress(e.target.value)} onBlur={onAddressBlur}
              placeholder="Address..." className="h-9 text-[13px]" />
          </Row>
          <Row label="Tags" cellClass={ghostClass}>
            <Input value={tags} onChange={(e) => setTags(e.target.value)} onBlur={onTagsBlur}
              placeholder="vip, enterprise" className="h-9 text-[13px]" />
          </Row>
        </div>
      </Section>

      {/* === Card 3: Custom fields === */}
      {fieldsLoaded && customFields.length > 0 && (
        <Section title="Custom fields">
          <div className="space-y-0.5">
            {customFields.map((field) => {
              const val = fieldValues[field.id] ?? "";
              const opts = field.options ? JSON.parse(field.options) as string[] : [];
              const isTextarea = field.type === "TEXTAREA";
              return (
                <Row key={field.id} label={field.name} cellClass={ghostClass}>
                  {field.type === "SELECT" ? (
                    <CustomSelect value={val} onChange={(v) => saveCustomField(field.id, v)}
                      placeholder="None"
                      options={[{ value: "", label: "None" }, ...opts.map((o) => ({ value: o, label: o }))]} />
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
      <Section title="Stats">
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
            <div className="text-[10px] font-medium text-slate-400 uppercase">Deals</div>
            <div className="mt-0.5 text-[16px] font-bold text-blue-600">{customer._count.deals}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
            <div className="text-[10px] font-medium text-slate-400 uppercase">Created</div>
            <div className="mt-0.5 text-[13px] font-semibold text-slate-800">{formatDate(customer.createdAt)}</div>
          </div>
        </div>
      </Section>

      </fieldset>

      {/* === Danger zone === */}
      {can.delete && <Section>
        <button onClick={handleDelete}
          className="flex items-center gap-2 text-[12px] font-medium text-red-600 hover:text-red-700">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2" /></svg>
          Delete this customer
        </button>
      </Section>}
    </div>
  );
}

// ========== Create Customer Modal ==========
function CreateCustomerModal({ members, spaceId, leadOptions, onClose, onSuccess }: { members: Member[]; spaceId: string; leadOptions: LeadOptions; onClose: () => void; onSuccess: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [company, setCompany] = useState("");
  const [tags, setTags] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [leadSourceId, setLeadSourceId] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await createCustomer({ name: name.trim(), email: email || undefined, phone: phone || undefined, company: company || undefined, tags: tags || undefined, ownerId: ownerId || undefined, leadSourceId: leadSourceId || undefined, spaceId });
      toast.success("Đã thêm khách hàng"); onSuccess();
    } catch (err) { toast.error(actionErrorMessage(err, "Không thêm được khách hàng")); }
    finally { setSaving(false); }
  }

  return (
    <Modal onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 className="text-[16px] font-bold text-slate-900">Add customer</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-slate-400 hover:bg-slate-100">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
          </button>
        </div>
        <div className="px-6 py-5 space-y-4">
          <div>
            <label className="text-[13px] font-medium text-slate-700">Name <span className="text-red-500">*</span></label>
            <input value={name} onChange={(e) => setName(e.target.value)} required autoFocus
              className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-[14px] focus:outline-none focus:ring-2 focus:ring-blue-400" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-[13px] font-medium text-slate-700">Email</label>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-[13px] focus:outline-none focus:ring-2 focus:ring-blue-400" />
            </div>
            <div>
              <label className="text-[13px] font-medium text-slate-700">Phone</label>
              <input value={phone} onChange={(e) => setPhone(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-[13px] focus:outline-none focus:ring-2 focus:ring-blue-400" />
            </div>
            <div>
              <label className="text-[13px] font-medium text-slate-700">Company</label>
              <input value={company} onChange={(e) => setCompany(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-[13px] focus:outline-none focus:ring-2 focus:ring-blue-400" />
            </div>
            <div>
              <label className="text-[13px] font-medium text-slate-700">Owner</label>
              <div className="mt-1"><CustomSelect value={ownerId} onChange={setOwnerId} placeholder="Select..." options={[{ value: "", label: "None", leading: <EmptyOptionAvatar /> }, ...members.map((m) => personOption(m))]} /></div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-[13px] font-medium text-slate-700">Nguồn lead</label>
              <div className="mt-1"><CustomSelect value={leadSourceId} onChange={setLeadSourceId} placeholder="Chọn nguồn…" options={[{ value: "", label: "Chưa gán" }, ...sourceSelectOptions(leadOptions, "")]} /></div>
            </div>
          </div>
          <div>
            <label className="text-[13px] font-medium text-slate-700">Tags</label>
            <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="vip, enterprise"
              className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-[13px] focus:outline-none focus:ring-2 focus:ring-blue-400" />
          </div>
        </div>
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-100">
          <button type="button" onClick={onClose} className="rounded-md px-4 py-2 text-[13px] font-medium text-slate-600 hover:bg-slate-100">Cancel</button>
          <button type="submit" disabled={saving}
            className="rounded-md bg-blue-600 px-5 py-2 text-[13px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
            {saving ? "Creating..." : "Create"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
