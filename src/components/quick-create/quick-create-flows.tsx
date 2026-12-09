"use client";

// Các bước của "+ Tạo nhanh" → Khách / Deal / Task-gắn-khách (OGS-62). Mỗi loại mở lại ĐÚNG form của tab gốc:
//  - Khách: CreateCustomerModal (OGS-57) — chọn space CRM nếu có nhiều; lưu xong mở hồ sơ khách vừa tạo.
//  - Deal: DealFormDialog (OGS-60) — đang ở hồ sơ khách thì điền sẵn khách, không thì chọn khách trước; lưu xong mở hồ sơ deal.
//  - Task ở hồ sơ khách: CreateCustomerTaskDialog (OGS-61) — điền sẵn khách, chọn được dự án đã gắn khách.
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
  return (
    <GoalModal
      open
      title={title}
      onClose={onClose}
      footer={
        <>
          <div className="flex-1" />
          <button type="button" className={BTN_SECONDARY} onClick={onClose}>
            Đóng
          </button>
        </>
      }
    >
      {state.status === "loading" ? (
        <p role="status" className="flex items-center gap-2 py-4 text-[13px] text-slate-500">
          <LoaderCircle size={14} className="animate-spin" aria-hidden /> Đang tải…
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
  const labelId = useId();
  return (
    <GoalModal
      open
      title={title}
      subtitle="Chọn space CRM để lưu"
      onClose={onClose}
      footer={
        <>
          <div className="flex-1" />
          <button type="button" className={BTN_SECONDARY} onClick={onClose}>
            Huỷ
          </button>
        </>
      }
    >
      <ModalField label="Space" labelId={labelId} required>
        <CustomSelect
          value=""
          onChange={(v) => v && onPick(v)}
          options={spaces.map((s) => ({ value: s.id, label: s.name }))}
          placeholder="Chọn space"
          aria-labelledby={labelId}
          emptyText="Không có space nào khớp"
        />
      </ModalField>
    </GoalModal>
  );
}

// ---------- Khách ----------

export function QuickCreateCustomerFlow({ spaces, currentSpaceId, onClose }: { spaces: QuickCreateSpaceRef[]; currentSpaceId: string | null; onClose: () => void }) {
  const router = useRouter();
  const [spaceId, setSpaceId] = useState<string | null>(() => preferredSpaceId(spaces, currentSpaceId));
  const form = useLoad(spaceId, () => getQuickCreateCustomerForm(spaceId ?? ""), "Không mở được form thêm khách — thử lại");
  const title = "Thêm khách hàng";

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

/** Chọn khách cho deal: space CRM (nếu nhiều) + tìm theo tên / mã CUS / Mã cũ. */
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
    "Không tải được danh sách khách — thử lại",
  );

  return (
    <GoalModal
      open
      title="Thêm deal"
      subtitle="Chọn khách hàng của deal"
      onClose={onClose}
      footer={
        <>
          <div className="flex-1" />
          <button type="button" className={BTN_SECONDARY} onClick={onClose}>
            Huỷ
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {spaces.length > 1 && (
          <ModalField label="Space" labelId={spaceLabelId} required>
            <CustomSelect
              value={spaceId}
              onChange={setSpaceId}
              options={spaces.map((s) => ({ value: s.id, label: s.name }))}
              placeholder="Chọn space"
              aria-labelledby={spaceLabelId}
              emptyText="Không có space nào khớp"
            />
          </ModalField>
        )}
        <ModalField label="Khách hàng" htmlFor={searchId} required>
          <div className="relative">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
            <input
              id={searchId}
              type="search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              disabled={!spaceId}
              placeholder={spaceId ? "Tìm theo tên, mã khách hoặc Mã cũ" : "Chọn space trước"}
              className={cn(MODAL_INPUT, "pl-8")}
              autoComplete="off"
            />
          </div>
        </ModalField>
        {results && (
          <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200" aria-live="polite">
            {results.status === "loading" ? (
              <p role="status" className="flex items-center gap-2 px-3 py-3 text-[13px] text-slate-500">
                <LoaderCircle size={14} className="animate-spin" aria-hidden /> Đang tìm…
              </p>
            ) : results.status === "error" ? (
              <p role="alert" className="px-3 py-3 text-[13px] text-red-700">
                {results.message}
              </p>
            ) : results.value.length === 0 ? (
              <p className="px-3 py-3 text-[13px] text-slate-500">Không có khách nào khớp</p>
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
                      {c.legacyCode && <span className="shrink-0 font-mono text-[11px] text-slate-400">Mã cũ {c.legacyCode}</span>}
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
  const router = useRouter();
  const [picked, setPicked] = useState<{ spaceId: string; customerId: string } | null>(() =>
    customer?.canDeal ? { spaceId: customer.spaceId, customerId: customer.id } : null,
  );
  const form = useLoad(
    picked ? `${picked.spaceId}:${picked.customerId}` : null,
    () => getQuickCreateDealForm(picked?.spaceId ?? "", picked?.customerId ?? ""),
    "Không mở được form thêm deal — thử lại",
  );

  if (!picked) return <CustomerPickerDialog spaces={spaces} currentSpaceId={currentSpaceId} onPick={setPicked} onClose={onClose} />;
  if (!form || form.status !== "ready") return <StatusDialog title="Thêm deal" state={form ?? { status: "loading" }} onClose={onClose} />;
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
  const router = useRouter();
  const projects = useLoad<CustomerWorkProject[]>(
    `${customer.spaceId}:${customer.id}`,
    () => getCustomerWork(customer.spaceId, customer.id).then((w) => w.projects),
    "Không mở được form tạo task — thử lại",
  );
  if (!projects || projects.status !== "ready") return <StatusDialog title="Tạo task" state={projects ?? { status: "loading" }} onClose={onClose} />;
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
