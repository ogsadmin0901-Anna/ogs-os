"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, useEffect, useId, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { ScrollTabsNav } from "@/components/os/scroll-tabs-nav";
import { OS_TAB_BAR_CLASS, osTabClass } from "@/components/os/os-ui";
import { ClientsCreateTaskButton } from "@/components/clients/clients-create-task";
import { ClientCreateStudio } from "@/components/create-studio/client-create-studio";
import {
  CLIENTS_CREATE_PARAM,
  CLIENTS_MAIN_ACTION_EVENT,
  CLIENTS_RESET_EVENT,
  CLIENTS_TAB_ICON,
  clientsBase,
  clientsCreateHref,
  type ClientsMainAction,
  type ClientsTab,
} from "@/lib/crm/clients-screen-model";
import type { GrowthSource } from "@/lib/crm/growth-source-model";
import { cn } from "@/lib/utils";

// OGS-356 — khung Client Studio V3 (mockup 2/4 + CSS 3/4, màu theo token OS): phần đầu màn (CLIENT MANAGEMENT · Khách hàng Studio · dòng phụ ·
// nút chính theo tab), ô "PHẠM VI KHÁCH HÀNG" dùng chung cho 4 tab (?customer=), thanh 4 tab ngang và thanh dưới cố định trên điện thoại
// (≤ 600px). Header OS giữ nguyên (không có ô DEMO / chọn vai mô phỏng của mockup).
//  - Đổi tab: giữ ?customer=, thân tab dựng lại (ô tìm trống), cuộn lên đầu trang.
//  - Bỏ lọc: về "Tất cả khách hàng" + thân tab dựng lại (xoá ô tìm / bộ lọc đang gõ).
//  - Nút chính: Tạo khách (link màn W24) · Đầu mối / Thêm link (nhờ thân tab mở hộp qua CLIENTS_MAIN_ACTION_EVENT) · Tạo việc (form W04).
// Ẩn / hiện nút theo clientsMainAction (máy chủ tính); máy chủ kiểm lại ở từng action / API.
// OGS-367: cờ createStudio.client bật (createStudio) → nút "＋ Tạo khách" mở drawer Create Studio (ClientCreateStudio) ngay trên màn thay vì
// sang trang W24; nút Tạo ở trạng thái trống của tab Danh sách mở cùng drawer qua CLIENTS_MAIN_ACTION_EVENT ("createClient"). autoCreate
// (?create=1 — /customers/new chuyển về) mở sẵn drawer 1 lần rồi bỏ tham số khỏi URL. Tắt cờ → link trang W24 như trước.

/** Thanh tab chữ gạch chân dùng chung (tab con: nguồn dịch vụ, chế độ xem…) — màn hẹp cuộn ngang, không xuống dòng. */
export function ClientsTabsBar<K extends string>({
  tabs,
  active,
  ariaLabel,
  small = false,
}: {
  tabs: readonly { key: K; href: string; label: ReactNode }[];
  active: K;
  ariaLabel: string;
  small?: boolean;
}) {
  return (
    <ScrollTabsNav ariaLabel={ariaLabel} activeKey={active} className={cn(OS_TAB_BAR_CLASS, "mb-[var(--os-block-gap)]")}>
      {tabs.map((tab) => {
        const on = tab.key === active;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={on ? "page" : undefined}
            className={cn(osTabClass(on), small ? "min-h-10 text-[13px]" : "min-h-11 text-[14px] md:min-h-10")}
          >
            {tab.label}
          </Link>
        );
      })}
    </ScrollTabsNav>
  );
}

/** Cuộn vùng nội dung (main#app-main cuộn riêng) và cửa sổ về đầu trang. */
function scrollToTop() {
  document.getElementById("app-main")?.scrollTo({ top: 0 });
  window.scrollTo({ top: 0 });
}

const PRIMARY =
  "inline-flex h-10 shrink-0 items-center justify-center gap-1 rounded-lg bg-os-primary px-4 text-[14px] font-semibold text-white transition-colors hover:bg-os-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/50 max-[600px]:mt-[15px] max-[600px]:h-auto max-[600px]:max-w-[130px] max-[600px]:whitespace-normal max-[600px]:p-2 max-[600px]:text-[12px]";

// ---------- Phần đầu màn ----------

export function ClientsStudioHeader({
  spaceId,
  action,
  customerId,
  source,
  createStudio = false,
  autoCreate = false,
}: {
  spaceId: string;
  action: ClientsMainAction | null;
  customerId: string | null;
  /** Tab Công việc · Vận hành thương mại: nguồn đang xem (chọn sẵn ở form Tạo việc). */
  source?: GrowthSource | null;
  /** OGS-367: cờ createStudio.client bật + người xem được tạo khách → Tạo khách mở drawer. */
  createStudio?: boolean;
  /** OGS-367: mở sẵn drawer Tạo khách (đến từ /customers/new). */
  autoCreate?: boolean;
}) {
  const t = useTranslations("components.clients.studio");
  const [createOpen, setCreateOpen] = useState(() => createStudio && autoCreate);
  // ?create=1 chỉ để mở sẵn 1 lần — bỏ khỏi URL (không tải lại trang) để tải lại / quay lại không mở drawer lần nữa.
  useEffect(() => {
    if (!autoCreate) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has(CLIENTS_CREATE_PARAM)) return;
    url.searchParams.delete(CLIENTS_CREATE_PARAM);
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, [autoCreate]);
  // Nút Tạo ở trạng thái trống của tab Danh sách nhờ phần đầu màn mở drawer.
  useEffect(() => {
    if (!createStudio) return;
    const handler = (e: Event) => {
      if ((e as CustomEvent<ClientsMainAction>).detail === "createClient") setCreateOpen(true);
    };
    window.addEventListener(CLIENTS_MAIN_ACTION_EVENT, handler);
    return () => window.removeEventListener(CLIENTS_MAIN_ACTION_EVENT, handler);
  }, [createStudio]);
  return (
    <section data-clients-studio-title className="mb-5 flex items-center justify-between gap-[15px] max-[600px]:mb-3.5 max-[600px]:items-start max-[600px]:gap-[5px]">
      <div className="min-w-0">
        <p className="text-[11px] font-extrabold tracking-[2px] text-os-accent max-[600px]:text-[10px]">{t("eyebrow")}</p>
        <h1 className="mt-1 text-[34px] font-bold leading-tight tracking-[-1.4px] text-os-ink max-[600px]:my-1 max-[600px]:text-[26px] max-[600px]:tracking-[-1px]">
          {t("tieuDe")} <span className="font-[350] text-os-muted max-[600px]:hidden">{t("tieuDeNhan")}</span>
        </h1>
        <p className="my-1 text-[14px] text-os-muted max-[600px]:text-[12px] max-[600px]:leading-[1.4]">{t("moTa")}</p>
      </div>
      {action && (
        <MainActionButton
          spaceId={spaceId}
          action={action}
          customerId={customerId}
          source={source ?? null}
          onCreateClient={createStudio ? () => setCreateOpen(true) : null}
        />
      )}
      {createStudio && <ClientCreateStudio spaceId={spaceId} open={createOpen} onClose={() => setCreateOpen(false)} />}
    </section>
  );
}

function MainActionButton({
  spaceId,
  action,
  customerId,
  source,
  onCreateClient,
}: {
  spaceId: string;
  action: ClientsMainAction;
  customerId: string | null;
  source: GrowthSource | null;
  /** OGS-367: có → Tạo khách mở drawer thay vì sang trang W24. */
  onCreateClient: (() => void) | null;
}) {
  const t = useTranslations("components.clients.studio");
  const label = t(`action.${action}`);
  if (action === "createClient") {
    if (onCreateClient) {
      return (
        <button type="button" id="clients-main-action" className={PRIMARY} onClick={onCreateClient} aria-haspopup="dialog">
          {label}
        </button>
      );
    }
    return (
      <Link href={clientsCreateHref(spaceId)} id="clients-main-action" className={PRIMARY}>
        {label}
      </Link>
    );
  }
  if (action === "createTask") {
    return <ClientsCreateTaskButton spaceId={spaceId} customerId={customerId} source={source} label={label} className={PRIMARY} id="clients-main-action" />;
  }
  return (
    <button
      type="button"
      id="clients-main-action"
      className={PRIMARY}
      onClick={() => {
        // Đầu mối / Working link gắn với 1 khách cụ thể.
        if (!customerId) {
          toast.info(t("chonKhachTruoc"));
          return;
        }
        window.dispatchEvent(new CustomEvent<ClientsMainAction>(CLIENTS_MAIN_ACTION_EVENT, { detail: action }));
      }}
    >
      {label}
    </button>
  );
}

/** Thân tab nghe nút chính ở đầu màn (Thêm đầu mối / Thêm link). */
export function useClientsMainAction(action: ClientsMainAction, onAction: () => void) {
  useEffect(() => {
    const handler = (e: Event) => {
      if ((e as CustomEvent<ClientsMainAction>).detail === action) onAction();
    };
    window.addEventListener(CLIENTS_MAIN_ACTION_EVENT, handler);
    return () => window.removeEventListener(CLIENTS_MAIN_ACTION_EVENT, handler);
  }, [action, onAction]);
}

// ---------- Ô Phạm vi khách hàng ----------

/** Giá trị dòng "Tất cả khách hàng". */
const ALL = "";

export function ClientsScopeBar({
  spaceId,
  customers,
  selected,
}: {
  spaceId: string;
  /** Chỉ khách trong phạm vi quyền (máy chủ đã lọc). */
  customers: readonly { id: string; name: string; code: string | null }[];
  /** Khách đang chọn — đã kiểm trong phạm vi; null = Tất cả (kể cả ?customer= ngoài phạm vi / không tồn tại). */
  selected: { id: string; name: string } | null;
}) {
  const t = useTranslations("components.clients.studio");
  const router = useRouter();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const id = useId();
  const options = [
    { value: ALL, label: t("tatCaKhachHang") },
    ...customers.map((c) => ({ value: c.id, label: c.code ? `${c.name} · ${c.code}` : c.name, keywords: c.code ?? undefined })),
  ];
  // Đổi khách: giữ tab + chế độ xem đang mở, chỉ đổi ?customer=.
  const hrefFor = (customerId: string | null) => {
    const q = new URLSearchParams(params?.toString() ?? "");
    if (customerId) q.set("customer", customerId);
    else q.delete("customer");
    const s = q.toString();
    return s ? `${clientsBase(spaceId)}?${s}` : clientsBase(spaceId);
  };
  return (
    <section
      aria-busy={pending}
      data-clients-scope
      className="mb-4 flex items-center gap-[18px] rounded-[14px] border border-os-line bg-os-accent-soft px-[18px] py-[15px] max-[600px]:mb-3 max-[600px]:grid max-[600px]:grid-cols-[1fr_auto] max-[600px]:gap-2 max-[600px]:rounded-[10px] max-[600px]:p-2.5"
    >
      <div className="flex items-center gap-2.5 max-[600px]:block">
        <label htmlFor={id} className="shrink-0 text-[11px] font-extrabold tracking-[0.7px] text-os-ink max-[600px]:block max-[600px]:text-[10px]">
          {t("phamVi")}
        </label>
        <div className="min-w-[195px] max-[600px]:mt-1 max-[600px]:w-full max-[600px]:min-w-0">
          <CustomSelect
            id={id}
            size="sm"
            value={selected?.id ?? ALL}
            options={options}
            alwaysSearchable
            onChange={(next) => {
              if (next === (selected?.id ?? ALL)) return;
              start(() => router.push(hrefFor(next || null)));
            }}
          />
        </div>
      </div>
      <div className="min-w-0 flex-1 text-[14px] max-[600px]:hidden">
        <b className="block truncate text-os-ink" data-clients-scope-title>
          {selected ? selected.name : t("toanBoKhachHang")}
        </b>
        <small className="block text-[12px] text-os-muted">{selected ? t("giuKhachKhiDoiTab") : t("apDungMoiTab")}</small>
      </div>
      <button
        type="button"
        onClick={() => {
          window.dispatchEvent(new Event(CLIENTS_RESET_EVENT));
          if (selected) start(() => router.push(hrefFor(null)));
        }}
        className="inline-flex h-9 shrink-0 items-center rounded-lg border border-os-line bg-transparent px-3 text-[13px] font-medium text-os-ink hover:bg-os-surface max-[600px]:h-auto max-[600px]:self-end max-[600px]:px-[9px] max-[600px]:py-[7px] max-[600px]:text-[12px]"
      >
        {t("boLoc")}
      </button>
    </section>
  );
}

// ---------- Thanh 4 tab ----------

export interface ClientsStudioTab {
  key: ClientsTab;
  href: string;
}

const noopSubscribe = () => () => {};

/** true khi đã chạy ở trình duyệt (có document.body để portal). */
function useIsClient(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

/**
 * Thanh tab ngang (mọi cỡ màn) + thanh dưới cố định cùng 4 nút (≤ 600px).
 * Thanh dưới portal ra document.body: khung nội dung có hiệu ứng animate-fade-in (transform) làm `position: fixed` bám theo khối cha
 * thay vì màn hình → thanh trôi theo trang (UI/UX OGS-356). Đáy trang chừa chỗ qua --os-subbar-h (globals.css).
 */
export function ClientsStudioTabs({ tabs, active }: { tabs: readonly ClientsStudioTab[]; active: ClientsTab }) {
  const t = useTranslations("components.clients.studio");
  const isClient = useIsClient();
  const label = (key: ClientsTab) => t(`tab.${key}`);
  return (
    <>
      <nav
        aria-label={t("cacTab")}
        data-clients-tabs
        className="mb-[19px] flex gap-[5px] rounded-[13px] border border-os-line bg-os-surface p-[5px] shadow-[0_4px_20px_#132b1510] max-[600px]:mb-[13px] max-[600px]:gap-px max-[600px]:rounded-[9px] max-[600px]:p-[3px]"
      >
        {tabs.map((tab) => {
          const on = tab.key === active;
          return (
            <Link
              key={tab.key}
              href={tab.href}
              scroll={false}
              onClick={scrollToTop}
              aria-current={on ? "page" : undefined}
              className={cn(
                "flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-[9px] px-2 py-[11px] text-center text-[14px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/50 max-[600px]:px-1 max-[600px]:py-[9px] max-[600px]:text-[12px]",
                on ? "bg-os-accent-soft font-extrabold text-os-accent" : "font-medium text-os-muted hover:text-os-ink",
              )}
            >
              <span aria-hidden className="w-5 max-[900px]:hidden">
                {CLIENTS_TAB_ICON[tab.key]}
              </span>
              {label(tab.key)}
            </Link>
          );
        })}
      </nav>
      {isClient &&
        createPortal(
          <nav
            aria-label={t("cacTabDuoi")}
            data-clients-bottom-bar
            className="no-print fixed inset-x-0 bottom-[calc(var(--os-tabbar-h)+env(safe-area-inset-bottom))] z-[6] hidden border-t border-os-line bg-os-surface px-1.5 pt-[5px] pb-[7px] shadow-[0_-3px_15px_#11111108] max-[600px]:flex"
          >
            {tabs.map((tab) => {
              const on = tab.key === active;
              return (
                <Link
                  key={tab.key}
                  href={tab.href}
                  scroll={false}
                  onClick={scrollToTop}
                  aria-current={on ? "page" : undefined}
                  className={cn(
                    "flex min-h-11 flex-1 flex-col items-center justify-center rounded-lg py-[5px] text-[11px] font-[650]",
                    on ? "bg-os-accent-soft text-os-accent" : "text-os-muted",
                  )}
                >
                  <span aria-hidden className="block text-[19px] leading-[1.2]">
                    {CLIENTS_TAB_ICON[tab.key]}
                  </span>
                  {label(tab.key)}
                </Link>
              );
            })}
          </nav>,
          document.body,
        )}
    </>
  );
}

// ---------- Thân tab ----------

/** Bọc thân tab: nút "Bỏ lọc" dựng lại thân tab (xoá ô tìm / bộ lọc đang gõ) kể cả khi URL không đổi. */
export function ClientsTabBody({ children }: { children: ReactNode }) {
  const [round, setRound] = useState(0);
  useEffect(() => {
    const reset = () => setRound((n) => n + 1);
    window.addEventListener(CLIENTS_RESET_EVENT, reset);
    return () => window.removeEventListener(CLIENTS_RESET_EVENT, reset);
  }, []);
  return <Fragment key={round}>{children}</Fragment>;
}
