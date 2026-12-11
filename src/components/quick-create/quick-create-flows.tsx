"use client";

// Các bước của "+ Tạo nhanh" → Khách / Deal / Task-gắn-khách (OGS-62). Mỗi loại mở lại ĐÚNG form của tab gốc:
//  - Khách: CreateCustomerModal (OGS-57) — chọn space CRM nếu có nhiều; lưu xong mở hồ sơ khách vừa tạo.
//  - Deal: DealFormDialog (OGS-60) — đang ở hồ sơ khách thì điền sẵn khách, không thì chọn khách trước; lưu xong mở hồ sơ deal.
//  - Task ở hồ sơ khách: CreateCustomerTaskDialog (OGS-61) — điền sẵn khách, lưu vào space Clients của khách (OGS-150), chọn được dự án của khách trong Clients.
// Không có ô nhập mã tay (mã CUS / DEAL do hệ thống cấp). Quyền: server kiểm lại ở từng action.

import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, Search } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { BTN_SECONDARY, GoalModal, MODAL_INPUT, ModalField } from "@/components/goals/goal-modal";
import { CreateCustomerModal } from "@/components/spaces/customer-list";
import { DealFormDialog } from "@/components/crm/deals/deal-form-dialog";
import { CreateCustomerTaskDialog } from "@/components/sales/customer/customer-linked-work-dialogs";
import {
  getQuickCreateCustomerForm,
  getQuickCreateDealForm,
  searchQuickCreateCustomers,
  type QuickCreateCustomerOption,
  type QuickCreateResult,
} from "@/actions/quick-create";
import { getCustomerWork, type CustomerWorkProject } from "@/actions/crm-customer-work";
import { actionErrorMessage } from "@/lib/action-error";
import { customerHref, dealHref } from "@/lib/search/global-search-model";
import { preferredSpaceId, type QuickCreateMenu, type QuickCreateSpaceRef } from "@/lib/quick-create/quick-create-menu-model";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

type Loadable<T> = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; value: T };

const SEARCH_DEBOUNCE_MS = 250;

/** Nạp dữ liệu theo `key` (đổi key → nạp lại); key null → không nạp. */
function useLoad<T>(key: string | null, load: () => Promise<T>, fallbackError: string): Loadable<T> | null {
  const [state, setState] = useState<{ key: string; value: Loadable<T> } | null>(null);
  useEffect(() => {
    if (!key) return;
    let alive = true;
    setState({ key, value: { status: "loading" } });
    load()
      .then((value) => alive && setState({ key, value: { status: "ready", value } }))
      .catch((err: unknown) => alive && setState({ key, value: { status: "error", message: actionErrorMessage(err, fallbackError) } }));
    return () => {
      alive = false;
    };
    // `load` đổi mỗi lần render — chỉ nạp lại khi đổi key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!key) return null;
  return state?.key === key ? state.value : { status: "loading" };
}

/** Hộp chờ / lỗi trong lúc nạp dữ liệu form. */
function StatusDialog({ title, state, onClose }: { title: string; state: { status: "loading" } | { status: "error"; message: string }; onClose: () => void }) {
  const tr = useTranslations("components.quickCreate.quickCreateFlows");
  return (
    <GoalModal
      open
      title={title}
      onClose={onClose}
      footer={
        <>
          <div className="flex-1" />
          <button type="button" className={BTN_SECONDARY} onClick={onClose}>
            {tr("dong")}
          </button>
        </>
      }
    >
      {state.status === "loading" ? (
        <p role="status" className="flex items-center gap-2 py-4 text-[13px] text-slate-500">
          <LoaderCircle size={14} className="animate-spin" aria-hidden /> {tr("dangTai")}
        </p>
      ) : (
        <p role="alert" className="py-4 text-[13px] text-red-700">
          {state.message}
        </p>
      )}
    </GoalModal>
  );
}

/** Chọn space CRM (khi người dùng ở nhiều space CRM và không đứng trong space nào trong số đó). */
function SpacePickerDialog({ title, spaces, onPick, onClose }: { title: string; spaces: QuickCreateSpaceRef[]; onPick: (spaceId: string) => void; onClose: () => void }) {
  const tr = useTranslations("components.quickCreate.quickCreateFlows");
  const labelId = useId();
  return (
    <GoalModal
      open
      title={title}
      subtitle={tr("chonSpaceCRMDeLuu")}
      onClose={onClose}
      footer={
        <>
          <div className="flex-1" />
          <button type="button" className={BTN_SECONDARY} onClick={onClose}>
            {tr("huy")}
          </button>
        </>
      }
    >
      <ModalField label={tr("space")} labelId={labelId} required>
        <CustomSelect
          value=""
          onChange={(v) => v && onPick(v)}
          options={spaces.map((s) => ({ value: s.id, label: s.name }))}
          placeholder={tr("chonSpace")}
          aria-labelledby={labelId}
          emptyText={tr("khongCoSpaceNaoKhop")}
        />
      </ModalField>
    </GoalModal>
  );
}

// ---------- Khách ----------

export function QuickCreateCustomerFlow({ spaces, currentSpaceId, onClose }: { spaces: QuickCreateSpaceRef[]; currentSpaceId: string | null; onClose: () => void }) {
  const tr = useTranslations("components.quickCreate.quickCreateFlows");
  const router = useRouter();
  const [spaceId, setSpaceId] = useState<string | null>(() => preferredSpaceId(spaces, currentSpaceId));
  const form = useLoad(spaceId, () => getQuickCreateCustomerForm(spaceId ?? ""), tr("khongMoDuocFormThem"));
  const title = tr("themKhachHang");

  if (!spaceId) return <SpacePickerDialog title={title} spaces={spaces} onPick={setSpaceId} onClose={onClose} />;
  if (!form || form.status !== "ready") return <StatusDialog title={title} state={form ?? { status: "loading" }} onClose={onClose} />;
  return (
    <CreateCustomerModal
      spaceId={spaceId}
      members={form.value.members}
      leadOptions={form.value.leadOptions}
      // Trùng tên: server kiểm lại khi lưu và báo ngay dưới ô Tên (thanh trên không nạp cả danh sách khách).
      customers={[]}
      onClose={onClose}
      onSuccess={(customerId) => {
        onClose();
        router.push(customerHref(spaceId, customerId));
      }}
    />
  );
}

// ---------- Deal ----------

/** Chọn khách cho deal: space CRM (nếu nhiều) + tìm theo tên / mã khách. */
function CustomerPickerDialog({
  spaces,
  currentSpaceId,
  onPick,
  onClose,
}: {
  spaces: QuickCreateSpaceRef[];
  currentSpaceId: string | null;
  onPick: (picked: { spaceId: string; customerId: string }) => void;
  onClose: () => void;
}) {
  const tr = useTranslations("components.quickCreate.quickCreateFlows");
  const spaceLabelId = useId();
  const searchId = useId();
  const [spaceId, setSpaceId] = useState(() => preferredSpaceId(spaces, currentSpaceId) ?? "");
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [query]);
  const results = useLoad<QuickCreateCustomerOption[]>(
    spaceId ? `${spaceId}:${debounced}` : null,
    () => searchQuickCreateCustomers(spaceId, debounced),
    tr("khongTaiDuocDanhSach"),
  );

  return (
    <GoalModal
      open
      title={tr("themDeal")}
      subtitle={tr("chonKhachHangCuaDeal")}
      onClose={onClose}
      footer={
        <>
          <div className="flex-1" />
          <button type="button" className={BTN_SECONDARY} onClick={onClose}>
            {tr("huy")}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {spaces.length > 1 && (
          <ModalField label={tr("space")} labelId={spaceLabelId} required>
            <CustomSelect
              value={spaceId}
              onChange={setSpaceId}
              options={spaces.map((s) => ({ value: s.id, label: s.name }))}
              placeholder={tr("chonSpace")}
              aria-labelledby={spaceLabelId}
              emptyText={tr("khongCoSpaceNaoKhop")}
            />
          </ModalField>
        )}
        <ModalField label={tr("khachHang")} htmlFor={searchId} required>
          <div className="relative">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
            <input
              id={searchId}
              type="search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              disabled={!spaceId}
              placeholder={spaceId ? tr("timTheoTenMaKhach") : tr("chonSpaceTruoc")}
              className={cn(MODAL_INPUT, "pl-8")}
              autoComplete="off"
            />
          </div>
        </ModalField>
        {results && (
          <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200" aria-live="polite">
            {results.status === "loading" ? (
              <p role="status" className="flex items-center gap-2 px-3 py-3 text-[13px] text-slate-500">
                <LoaderCircle size={14} className="animate-spin" aria-hidden /> {tr("dangTim")}
              </p>
            ) : results.status === "error" ? (
              <p role="alert" className="px-3 py-3 text-[13px] text-red-700">
                {results.message}
              </p>
            ) : results.value.length === 0 ? (
              <p className="px-3 py-3 text-[13px] text-slate-500">{tr("khongCoKhachNaoKhop")}</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {results.value.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => onPick({ spaceId, customerId: c.id })}
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-slate-50 focus-visible:bg-blue-50 focus-visible:outline-none"
                    >
                      <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{c.name}</span>
                      {c.code && <span className="shrink-0 font-mono text-[11px] text-slate-500">{c.code}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </GoalModal>
  );
}

export function QuickCreateDealFlow({
  spaces,
  currentSpaceId,
  customer,
  onClose,
}: {
  spaces: QuickCreateSpaceRef[];
  currentSpaceId: string | null;
  /** Đang ở hồ sơ khách và được tạo deal cho khách đó → điền sẵn, bỏ bước chọn khách. */
  customer: QuickCreateMenu["customer"];
  onClose: () => void;
}) {
  const tr = useTranslations("components.quickCreate.quickCreateFlows");
  const router = useRouter();
  const [picked, setPicked] = useState<{ spaceId: string; customerId: string } | null>(() =>
    customer?.canDeal ? { spaceId: customer.spaceId, customerId: customer.id } : null,
  );
  const form = useLoad(
    picked ? `${picked.spaceId}:${picked.customerId}` : null,
    () => getQuickCreateDealForm(picked?.spaceId ?? "", picked?.customerId ?? ""),
    tr("khongMoDuocFormThem2"),
  );

  if (!picked) return <CustomerPickerDialog spaces={spaces} currentSpaceId={currentSpaceId} onPick={setPicked} onClose={onClose} />;
  if (!form || form.status !== "ready") return <StatusDialog title={tr("themDeal")} state={form ?? { status: "loading" }} onClose={onClose} />;
  return (
    <DealFormDialog
      spaceId={picked.spaceId}
      customerId={picked.customerId}
      customerName={form.value.customerName}
      data={form.value.data}
      members={form.value.members}
      meId={form.value.meId}
      deal={null}
      onClose={onClose}
      onSaved={(saved) => {
        onClose();
        router.push(dealHref(picked.spaceId, saved.id, picked.customerId));
      }}
    />
  );
}

// ---------- Task gắn khách (đang ở hồ sơ khách) ----------

export function QuickCreateCustomerTaskFlow({
  customer,
  onClose,
  onCreated,
}: {
  customer: NonNullable<QuickCreateMenu["customer"]>;
  onClose: () => void;
  onCreated: (created: QuickCreateResult) => void;
}) {
  const tr = useTranslations("components.quickCreate.quickCreateFlows");
  const router = useRouter();
  const projects = useLoad<CustomerWorkProject[]>(
    `${customer.spaceId}:${customer.id}`,
    () => getCustomerWork(customer.spaceId, customer.id).then((w) => w.projects),
    tr("khongMoDuocFormTao"),
  );
  if (!projects || projects.status !== "ready") return <StatusDialog title={tr("taoTask")} state={projects ?? { status: "loading" }} onClose={onClose} />;
  return (
    <CreateCustomerTaskDialog
      spaceId={customer.spaceId}
      customerId={customer.id}
      customerName={customer.name}
      projects={projects.value}
      onClose={onClose}
      onCreated={(created) => {
        onCreated(created);
        onClose();
        // Tab Dự án & Việc của hồ sơ đang mở thấy ngay task vừa tạo.
        router.refresh();
      }}
    />
  );
}
