"use client";

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CARD } from "@/components/sales/customer/customer-styles";
import { Icon } from "@/components/sales/customer/customer-icons";
import { CUSTOMER_TABPANEL_ID, customerTabHref, customerTabId, type CustomerTab } from "@/components/sales/customer/customer-tabs";
import { customerListHref, customerListSearchKey } from "@/lib/crm/customer-profile-model";
import { useTranslations } from "next-intl";

// Thanh tab hồ sơ khách (role=tablist): ←/→/Home/End chuyển focus, Enter/Space mở tab. Tab đổi qua URL (?tab=)
// → server render nội dung; tab vừa bấm được đánh dấu ngay (không chờ server).
// OGS-210: mục đầu "Danh sách" là LINK về danh sách khách (giữ bộ lọc đang dùng — danh sách lưu ?… vào sessionStorage), không phải tab.
// Desktop (≥ lg): tab không đủ chỗ dồn vào nút "Thêm ▾" (kiểu Bitrix24), tab đang mở luôn hiện.
// Mobile: cuộn ngang.

interface CustomerTabBarProps {
  base: string;
  /** Space của khách — link "Danh sách" về /spaces/<space>/customers (kèm bộ lọc đã lưu). */
  spaceId: string;
  active: CustomerTab;
  counts: Partial<Record<CustomerTab, number>>;
  /** Số cần chú ý (VD việc quá hạn) — badge đỏ. */
  alerts?: Partial<Record<CustomerTab, number>>;
  /** Tab người xem được thấy (server lọc theo quyền — tab Hợp đồng & Thanh toán chỉ khi có quyền Finance). */
  tabs: readonly TabDef[];
}

type TabDef = { key: CustomerTab; label: string };

const TAB_CLS =
  "relative flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500/50";
const MORE_WIDTH = 92;
const DESKTOP_QUERY = "(min-width: 1024px)";

function Badges({ count, alert, active }: { count?: number; alert?: number; active: boolean }) {
  const tr = useTranslations("components.sales.customer.customerTabBar");
  return (
    <>
      {count != null && count > 0 && (
        <span className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums ${active ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-slate-600"}`}>
          {count}
        </span>
      )}
      {alert != null && alert > 0 && (
        <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1.5 text-[11px] font-semibold tabular-nums text-white" title={tr("viecQuaHan", { alert })}>
          {alert}
        </span>
      )}
    </>
  );
}

export function CustomerTabBar({ base, spaceId, active, counts, alerts = {}, tabs: rawTabs }: CustomerTabBarProps) {
  const tr = useTranslations("components.sales.customer.customerTabBar");
  const tTab = useTranslations("common.customerProfileTab");
  const tabs: readonly TabDef[] = rawTabs.map((t) => ({ key: t.key, label: tTab(t.key) }));
  const router = useRouter();
  // Bộ lọc danh sách đọc sau khi gắn (sessionStorage chỉ có ở trình duyệt) — render đầu = trang danh sách gốc, không lệch hydrate.
  const [listHref, setListHref] = useState(() => customerListHref(spaceId, null));
  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = window.sessionStorage.getItem(customerListSearchKey(spaceId));
    } catch {
      stored = null;
    }
    setListHref(customerListHref(spaceId, stored));
  }, [spaceId]);
  const listLinkRef = useRef<HTMLAnchorElement>(null);
  // Tab vừa bấm (gắn với tab đang active lúc bấm) → khi server trả về tab mới thì tự bỏ.
  const [clicked, setClicked] = useState<{ key: CustomerTab; from: CustomerTab } | null>(null);
  const current = clicked && clicked.from === active ? clicked.key : active;
  const listRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  /** Số tab hiện trên thanh (desktop); null = hiện hết (mobile cuộn ngang / chưa đo). */
  const [fit, setFit] = useState<number | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  const tabsKey = tabs.map((t) => `${t.key}:${counts[t.key] ?? ""}:${alerts[t.key] ?? ""}`).join("|");
  useLayoutEffect(() => {
    const list = listRef.current;
    const measure = measureRef.current;
    if (!list || !measure) return;
    const compute = () => {
      if (!window.matchMedia(DESKTOP_QUERY).matches) return setFit(null);
      const widths = Array.from(measure.children).map((el) => (el as HTMLElement).offsetWidth);
      const avail = list.clientWidth - 16 - (listLinkRef.current?.offsetWidth ?? 0);
      const total = widths.reduce((s, w) => s + w, 0);
      if (total <= avail) return setFit(null);
      let used = MORE_WIDTH;
      let n = 0;
      while (n < widths.length && used + widths[n] <= avail) used += widths[n++];
      setFit(Math.max(1, n));
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(list);
    return () => ro.disconnect();
  }, [tabsKey]);

  // Thanh hiện `fit` tab đầu; tab đang mở nằm trong phần dư → thay vào vị trí cuối.
  let shown: readonly TabDef[] = tabs;
  let overflow: TabDef[] = [];
  if (fit != null && fit < tabs.length) {
    shown = tabs.slice(0, fit);
    overflow = tabs.slice(fit);
    const activeIdx = overflow.findIndex((t) => t.key === current);
    if (activeIdx >= 0) {
      const act = overflow[activeIdx];
      const last = shown[shown.length - 1];
      shown = [...shown.slice(0, -1), act];
      overflow = [last, ...overflow.filter((t) => t.key !== act.key)];
    }
  }

  // Mobile: cuộn ngang để tab đang mở nằm trong khung (không cuộn trang theo chiều dọc).
  useEffect(() => {
    const list = listRef.current;
    const el = list?.querySelector<HTMLElement>(`#${customerTabId(active)}`);
    if (!list || !el || fit != null) return;
    list.scrollLeft = Math.max(0, el.offsetLeft - list.clientWidth / 2 + el.clientWidth / 2);
  }, [active, fit]);

  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!moreRef.current?.contains(e.target as Node)) setMoreOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    moreRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => document.removeEventListener("mousedown", onDown);
  }, [moreOpen]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'));
    const idx = items.indexOf(document.activeElement as HTMLElement);
    if (idx < 0) return;
    let next = -1;
    if (e.key === "ArrowRight") next = (idx + 1) % items.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + items.length) % items.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = items.length - 1;
    else if (e.key === " " && items[idx].getAttribute("role") === "tab") {
      e.preventDefault();
      items[idx].click();
      return;
    }
    if (next < 0) return;
    e.preventDefault();
    items[next].focus();
  }

  function onMenuKey(e: KeyboardEvent<HTMLDivElement>) {
    const list = Array.from(moreRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    const idx = list.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      list[(idx + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setMoreOpen(false);
      moreRef.current?.querySelector<HTMLElement>("[data-more-trigger]")?.focus();
    } else if (e.key === "Tab") {
      setMoreOpen(false);
    }
  }

  const overflowActive = overflow.some((t) => t.key === current);
  const overflowAlert = overflow.reduce((s, t) => s + (alerts[t.key] ?? 0), 0);

  return (
    <div className={`${CARD} relative`}>
      {/* Hàng đo bề rộng từng tab (ẩn) */}
      <div ref={measureRef} aria-hidden className="pointer-events-none invisible absolute left-0 top-0 flex h-0 w-0 overflow-hidden">
        {tabs.map((t) => (
          <span key={t.key} className={TAB_CLS}>
            {t.label}
            <Badges count={counts[t.key]} alert={alerts[t.key]} active={false} />
          </span>
        ))}
      </div>
      <div ref={listRef} className={`flex px-2 ${fit == null ? "overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" : ""}`}>
        <Link ref={listLinkRef} href={listHref} className={`${TAB_CLS} text-slate-600 hover:text-slate-900`}>
          <Icon name="back" size={14} strokeWidth={2} />
          {tTab("list")}
        </Link>
        <span aria-hidden className="my-3 w-px shrink-0 bg-slate-200" />
        <div role="tablist" aria-label={tr("thongTinKhachHangTheo")} onKeyDown={onKeyDown} className="flex shrink-0">
        {shown.map((t) => {
          const isActive = t.key === current;
          return (
            <Link
              key={t.key}
              id={customerTabId(t.key)}
              href={customerTabHref(base, t.key)}
              scroll={false}
              role="tab"
              aria-selected={isActive}
              aria-controls={CUSTOMER_TABPANEL_ID}
              tabIndex={isActive ? 0 : -1}
              onClick={() => setClicked({ key: t.key, from: active })}
              className={`${TAB_CLS} ${isActive ? "text-blue-700" : "text-slate-600 hover:text-slate-900"}`}
            >
              {t.label}
              <Badges count={counts[t.key]} alert={alerts[t.key]} active={isActive} />
              <span aria-hidden className={`absolute inset-x-2 bottom-0 h-[2px] rounded-full transition-colors ${isActive ? "bg-blue-600" : "bg-transparent"}`} />
            </Link>
          );
        })}
        </div>
        {overflow.length > 0 && (
          <div ref={moreRef} className="relative ml-auto flex shrink-0 items-center">
            <button
              type="button"
              data-more-trigger
              onClick={() => setMoreOpen((o) => !o)}
              aria-haspopup="menu"
              aria-expanded={moreOpen}
              className={`${TAB_CLS} ${overflowActive ? "text-blue-700" : "text-slate-600 hover:text-slate-900"}`}
            >
              {tr("them")}
              {overflowAlert > 0 && <span className="h-2 w-2 rounded-full bg-red-600" aria-label={tr("canChuY", { overflowAlert })} />}
              <Icon name="chevron" size={13} strokeWidth={2.2} className={`transition-transform ${moreOpen ? "rotate-180" : ""}`} />
            </button>
            {moreOpen && (
              <div role="menu" aria-label={tr("mucKhac")} onKeyDown={onMenuKey} className="absolute right-0 top-full z-40 mt-1 w-60 rounded-lg border border-slate-200 bg-white p-1 shadow-lg shadow-slate-900/10">
                {overflow.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreOpen(false);
                      setClicked({ key: t.key, from: active });
                      router.push(customerTabHref(base, t.key), { scroll: false });
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-[13px] font-medium text-slate-700 outline-none hover:bg-slate-100 focus:bg-slate-100"
                  >
                    {t.label}
                    <span className="flex items-center gap-1">
                      <Badges count={counts[t.key]} alert={alerts[t.key]} active={false} />
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      {fit == null && <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-8 rounded-r-xl bg-gradient-to-l from-white to-transparent lg:hidden" />}
    </div>
  );
}
