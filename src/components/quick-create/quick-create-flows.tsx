"use client";

// Các bước của "+ Tạo nhanh" → Khách / Deal / Task-gắn-khách (OGS-62). Mỗi loại mở lại ĐÚNG form của tab gốc:
//  - Khách: CreateCustomerModal (OGS-57) — luôn lưu vào space Clients (OGS-383, không hỏi space); lưu xong mở hồ sơ khách vừa tạo. OGS-367:
//    cờ createStudio.client bật (`studio`) → mở thẳng drawer Tạo khách hàng của Create Studio (ClientCreateStudio — cùng form màn Khách hàng).
//  - Deal: DealFormDialog (OGS-60) — chọn khách trước (OGS-447: tìm trong space Khách hàng xem được; đang chọn 1 khách ở Client 360 / hồ sơ
//    khách thì ô điền sẵn khách đó); lưu xong mở hồ sơ deal.
//  - Task ở hồ sơ khách: OGS-171 — dùng chung hộp Tạo việc (quick-create-button.tsx), điền sẵn Clients + khách.
// Không có ô nhập mã tay (mã CUS / DEAL do hệ thống cấp). Quyền: server kiểm lại ở từng action.

import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, Search } from "lucide-react";
import { BTN_SECONDARY, GoalModal, MODAL_INPUT, ModalField } from "@/components/goals/goal-modal";
import { CreateCustomerModal } from "@/components/spaces/customer-list";
import { ClientCreateStudio } from "@/components/create-studio/client-create-studio";
import { DealFormDialog } from "@/components/crm/deals/deal-form-dialog";
import {
  getQuickCreateCustomerForm,
  getQuickCreateDealForm,
  searchQuickCreateCustomers,
  type QuickCreateCustomerPick,
} from "@/actions/quick-create";
import { actionErrorMessage } from "@/lib/action-error";
import { customerHref, dealHref } from "@/lib/search/global-search-model";
import type { QuickCreateMenu, QuickCreateSpaceRef } from "@/lib/quick-create/quick-create-menu-model";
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

// ---------- Khách ----------

export function QuickCreateCustomerFlow({
  spaces,
  studio = false,
  onClose,
}: {
  /** OGS-383: chỉ space Clients (0 / 1 phần tử). */
  spaces: QuickCreateSpaceRef[];
  /** OGS-367: cờ createStudio.client — mở drawer Create Studio thay form cũ. */
  studio?: boolean;
  onClose: () => void;
}) {
  const tr = useTranslations("components.quickCreate.quickCreateFlows");
  const router = useRouter();
  // OGS-383: khách chỉ lưu vào space Clients — máy chủ chỉ gửi space Clients (0 / 1 phần tử), không còn hộp "Chọn không gian".
  const spaceId = spaces[0]?.id ?? null;
  const form = useLoad(studio ? null : spaceId, () => getQuickCreateCustomerForm(spaceId ?? ""), tr("khongMoDuocFormThem"));
  const title = tr("themKhachHang");

  if (!spaceId) return <StatusDialog title={title} state={{ status: "error", message: tr("chuaCoKhongGianClients") }} onClose={onClose} />;
  if (studio) return <ClientCreateStudio spaceId={spaceId} open onClose={onClose} />;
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

/**
 * Chọn khách cho thương vụ: tìm theo tên / mã CUS trong space Khách hàng người dùng xem được (OGS-447 — không còn chọn space: trước đây
 * space chọn sẵn có thể là FIN nên không ra khách của space Khách hàng). Đang chọn 1 khách (Client 360 / hồ sơ khách) → ô điền sẵn tên
 * khách đó, xoá đi gõ lại được. Bấm 1 khách → form thương vụ theo space của khách.
 */
function CustomerPickerDialog({
  initialQuery,
  onPick,
  onClose,
}: {
  initialQuery: string;
  onPick: (picked: { spaceId: string; customerId: string }) => void;
  onClose: () => void;
}) {
  const tr = useTranslations("components.quickCreate.quickCreateFlows");
  const searchId = useId();
  const [query, setQuery] = useState(initialQuery);
  const [debounced, setDebounced] = useState(initialQuery.trim());
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [query]);
  const results = useLoad<QuickCreateCustomerPick[]>(`q:${debounced}`, () => searchQuickCreateCustomers(debounced), tr("khongTaiDuocDanhSach"));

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
        <ModalField label={tr("khachHang")} htmlFor={searchId} required>
          <div className="relative">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
            <input
              id={searchId}
              type="search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tr("timTheoTenMaKhach")}
              className={cn(MODAL_INPUT, "pl-8")}
              autoComplete="off"
              data-quick-deal-customer-search=""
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
                      onClick={() => onPick({ spaceId: c.spaceId, customerId: c.id })}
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
  customer,
  onClose,
}: {
  /** Đang chọn 1 khách (Client 360 ?customer= / hồ sơ khách) → ô Khách hàng điền sẵn khách đó (OGS-447). */
  customer: QuickCreateMenu["customer"];
  onClose: () => void;
}) {
  const tr = useTranslations("components.quickCreate.quickCreateFlows");
  const router = useRouter();
  const [picked, setPicked] = useState<{ spaceId: string; customerId: string } | null>(null);
  const form = useLoad(
    picked ? `${picked.spaceId}:${picked.customerId}` : null,
    () => getQuickCreateDealForm(picked?.spaceId ?? "", picked?.customerId ?? ""),
    tr("khongMoDuocFormThem2"),
  );

  if (!picked) return <CustomerPickerDialog initialQuery={customer?.name ?? ""} onPick={setPicked} onClose={onClose} />;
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
