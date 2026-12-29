"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Building2,
  ChevronDown,
  ChevronUp,
  Keyboard,
  Languages,
  LayoutGrid,
  LifeBuoy,
  LogOut,
  Moon,
  PanelTop,
  Plus,
  Sun,
  BellRing,
  UserCog,
  UserRound,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { LanguageSwitch } from "@/components/i18n/language-switch";
import { MenuIcon } from "@/components/menu/menu-icon";
import { Switch } from "@/components/ui/switch";
import { UserAvatar } from "@/components/ui/user-avatar";
import { OPEN_ACCOUNT_EVENT } from "@/components/os/shell-events";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { getMyNotificationSettings, updateMyNotificationSettings } from "@/actions/notifications";
import { setMyUiTheme } from "@/actions/profile";
import { actionErrorMessage } from "@/lib/action-error";
import { activeMenuHref, type ResolvedMenuSection } from "@/lib/menu/menu-layout";
import type { MutableGroup, NotificationSettingsApi } from "@/lib/notifications/notification-model";
import { UI_THEME_ATTR, UI_THEMES, normalizeUiTheme, type UiTheme } from "@/lib/ui-theme-model";
import { ACCOUNT_HREF, ACCOUNT_NOTIFY_ROWS, COMPANY_SETTINGS_LINKS, accountMenuItems, type AccountItemKey } from "@/lib/app-shell/v63-frame-model";
import type { ShellSpace } from "@/lib/app-shell/app-nav-model";
import { ACCOUNT_MENU_SHORTCUTS } from "@/lib/app-shell/shell-ux-model";
import type { V63Role } from "@/lib/rbac/v63-model";
import { cn } from "@/lib/utils";

// Menu Account (OGS-214 — Mockup V6.3), mọi vai trò:
//  - Máy tính / tablet: ô Account ở đáy menu trái (avatar · tên · vai trò) — bấm mở menu nổi phía trên ô; avatar ở thanh trên mở cùng
//    menu (thả xuống). Bấm ra ngoài / Esc / chuyển trang → đóng.
//  - Điện thoại: avatar ở thanh trên (và nút "Tài khoản" trong menu Trang chủ của thanh dưới) mở cùng menu dạng sheet từ dưới lên.
// Mục: 7 mục chung đúng thứ tự + mục thêm theo vai (accountMenuItems — v63-frame-model.ts). Giao diện dùng đúng cột User.uiTheme và
// action của OGS-184; Ngôn ngữ dùng nút VI | EN (User.locale — OGS-373 mở lại cho mọi người); Cài đặt thông báo dùng bảng notification_settings (OGS-180):
// "Chờ duyệt" luôn nhận (khoá), "Bình luận và nhắc tên" = nhóm chat (bình luận + nhắc tên). Trang cũ ngoài menu (Goals, Users, space…)
// gom vào mục "Trang khác" (đóng sẵn) ngay trên Đăng xuất để không mất lối vào.

export interface AccountMenuData {
  user: { name: string; avatarUrl: string | null; roleText: string };
  /** Mọi vai V6.3 đang giữ ([] = người dùng cũ) — OGS-329: mục thêm của mọi vai. */
  v63Roles: readonly V63Role[];
  /** Trang cũ (menu theo profile + quyền). */
  userMenu: ResolvedMenuSection[];
  spaces: ShellSpace[];
  canCreateSpace: boolean;
  signOutAction: () => Promise<void>;
}

/** Mục mở rộng tại chỗ (mỗi lúc 1 mục). */
type Section = "notifications" | "shortcuts" | "company-settings" | "other";

const ROW =
  "flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[14px] text-os-ink transition-colors hover:bg-os-page focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40 md:min-h-9 md:text-[13px]";
const ICON_CLASS = "shrink-0 text-os-muted";

const ITEM_ICON: Record<AccountItemKey, LucideIcon> = {
  profile: UserRound,
  appearance: Sun,
  language: Languages,
  notifications: BellRing,
  shortcuts: Keyboard,
  "company-settings": Building2,
  "my-team": Users,
  "staff-accounts": UserCog,
  help: LifeBuoy,
  logout: LogOut,
};

/** Nội dung menu Account — dùng chung cho menu nổi (máy tính) và sheet (điện thoại). */
export function AccountMenuPanel({ data, close, header }: { data: AccountMenuData; close: () => void; header?: boolean }) {
  const t = useTranslations("components.accountMenu");
  const [section, setSection] = useState<Section | null>(null);
  const toggle = (s: Section) => setSection((cur) => (cur === s ? null : s));
  const items = accountMenuItems(data.v63Roles);
  const hasOther = data.userMenu.length > 0 || data.spaces.length > 0;

  const row = (key: AccountItemKey) => {
    const Icon = ITEM_ICON[key];
    const icon = <Icon size={16} strokeWidth={1.75} className={ICON_CLASS} aria-hidden />;
    const label = <span className="min-w-0 flex-1 truncate">{t(`item.${key}`)}</span>;
    switch (key) {
      case "profile":
        return <LinkRow key={key} href={ACCOUNT_HREF.profile} icon={icon} label={label} close={close} />;
      case "my-team":
        return <LinkRow key={key} href={ACCOUNT_HREF.myTeam} icon={icon} label={label} close={close} />;
      case "staff-accounts":
        return <LinkRow key={key} href={ACCOUNT_HREF.staffAccounts} icon={icon} label={label} close={close} />;
      case "help":
        return <LinkRow key={key} href={ACCOUNT_HREF.help} icon={icon} label={label} close={close} />;
      case "appearance":
        return (
          <div key={key} data-account-item={key} className="px-2.5 py-1.5">
            <div className="flex min-h-8 items-center gap-2.5 text-[14px] text-os-ink md:text-[13px]">
              {icon}
              {label}
            </div>
            <ThemeChooser />
          </div>
        );
      case "language":
        return (
          <div key={key} data-account-item={key} className="flex min-h-11 items-center gap-2.5 px-2.5 text-[14px] text-os-ink md:min-h-9 md:text-[13px]">
            {icon}
            {label}
            <LanguageSwitch />
          </div>
        );
      case "notifications":
      case "shortcuts":
      case "company-settings":
        return (
          <Expandable key={key} itemKey={key} icon={icon} label={label} open={section === key} onToggle={() => toggle(key)}>
            {key === "notifications" ? <NotificationRows /> : key === "shortcuts" ? <ShortcutRows /> : <CompanyLinks close={close} />}
          </Expandable>
        );
      case "logout":
        return (
          <div key={key} data-account-item={key}>
            {hasOther && (
              <Expandable
                itemKey="other"
                icon={<LayoutGrid size={16} strokeWidth={1.75} className={ICON_CLASS} aria-hidden />}
                label={<span className="min-w-0 flex-1 truncate">{t("trangKhac")}</span>}
                open={section === "other"}
                onToggle={() => toggle("other")}
              >
                <OtherPages data={data} close={close} />
              </Expandable>
            )}
            <form action={data.signOutAction} className="mt-1 border-t border-os-line pt-1">
              <button type="submit" className={cn(ROW, "font-medium text-os-danger")}>
                <LogOut size={16} strokeWidth={1.75} className="shrink-0" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{t("item.logout")}</span>
              </button>
            </form>
          </div>
        );
    }
  };

  return (
    <div role="group" aria-label={t("menuTaiKhoan")} data-account-menu className="space-y-0.5 text-os-ink">
      {header && (
        <div className="mb-1 flex items-center gap-2.5 border-b border-os-line px-2.5 pb-2.5 pt-1">
          <UserAvatar name={data.user.name} avatarUrl={data.user.avatarUrl} className="h-9 w-9 shrink-0 rounded-full bg-os-accent-soft text-[12px] font-semibold text-os-accent-ink" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-semibold">{data.user.name}</span>
            <span className="block truncate text-[12px] text-os-muted">{data.user.roleText}</span>
          </span>
        </div>
      )}
      {items.map(row)}
    </div>
  );
}

function LinkRow({ href, icon, label, close }: { href: string; icon: React.ReactNode; label: React.ReactNode; close: () => void }) {
  return (
    <Link href={href} onClick={close} className={ROW}>
      {icon}
      {label}
    </Link>
  );
}

function Expandable({
  itemKey,
  icon,
  label,
  open,
  onToggle,
  children,
}: {
  itemKey: string;
  icon: React.ReactNode;
  label: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <div data-account-item={itemKey}>
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={id} className={ROW}>
        {icon}
        {label}
        {open ? <ChevronUp size={14} className={ICON_CLASS} aria-hidden /> : <ChevronDown size={14} className={ICON_CLASS} aria-hidden />}
      </button>
      {open && (
        <div id={id} className="mb-1 ml-[30px] mr-1 rounded-lg bg-os-page px-2.5 py-1.5">
          {children}
        </div>
      )}
    </div>
  );
}

const THEME_ICON: Record<UiTheme, LucideIcon> = { light: Sun, dark: Moon, "green-top": PanelTop };
const THEME_LABEL = { light: "sang", dark: "toi", "green-top": "sangDauTrangXanh" } as const satisfies Record<UiTheme, string>;

/** Giao diện: Sáng | Tối | Sáng, đầu trang xanh (OGS-293 đổi tên, giá trị lưu vẫn "green-top") — áp ngay (đổi <html data-ui-theme>), lưu vào tài khoản như thẻ Theme của Hồ sơ (OGS-184). */
function ThemeChooser() {
  const t = useTranslations("components.profile.themeCard");
  const tMenu = useTranslations("components.accountMenu");
  const [current, setCurrent] = useState<UiTheme>(() =>
    typeof document === "undefined" ? "light" : normalizeUiTheme(document.documentElement.getAttribute(UI_THEME_ATTR)),
  );
  const [pending, startTransition] = useTransition();
  const apply = (theme: UiTheme) => document.documentElement.setAttribute(UI_THEME_ATTR, theme);

  function choose(next: UiTheme) {
    if (next === current || pending) return;
    const prev = current;
    apply(next);
    setCurrent(next);
    startTransition(async () => {
      try {
        await setMyUiTheme(next);
      } catch (err) {
        apply(prev);
        setCurrent(prev);
        toast.error(actionErrorMessage(err, t("khongLuuDuocTheme")));
      }
    });
  }

  return (
    <div role="radiogroup" aria-label={tMenu("item.appearance")} aria-busy={pending || undefined} className="mt-1 grid grid-cols-3 gap-1.5">
      {UI_THEMES.map((theme) => {
        const on = theme === current;
        const Icon = THEME_ICON[theme];
        return (
          <button
            key={theme}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={pending && !on}
            onClick={() => choose(theme)}
            className={cn(
              "flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-lg border px-1 py-1 text-center text-[12px] font-medium leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40 disabled:cursor-wait md:min-h-10",
              on ? "border-os-accent bg-os-accent-soft text-os-accent-ink" : "border-os-line text-os-muted hover:bg-os-page hover:text-os-ink",
            )}
          >
            <Icon size={14} strokeWidth={1.75} aria-hidden />
            <span>{t(THEME_LABEL[theme])}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Cài đặt thông báo: Giao việc · Chờ duyệt (luôn nhận) · Nhắc hạn · Bình luận và nhắc tên — lưu ngay khi gạt (notification_settings). */
function NotificationRows() {
  const t = useTranslations("components.accountMenu");
  const tCard = useTranslations("components.profile.notificationSettingsCard");
  const id = useId();
  const [settings, setSettings] = useState<NotificationSettingsApi | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState<MutableGroup | null>(null);
  const latest = useRef<NotificationSettingsApi | null>(null);

  useEffect(() => {
    let alive = true;
    getMyNotificationSettings()
      .then((s) => {
        if (!alive) return;
        latest.current = s;
        setSettings(s);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  async function toggle(key: MutableGroup, value: boolean) {
    const prev = latest.current;
    if (!prev) return;
    const optimistic = { ...prev, [key]: value };
    latest.current = optimistic;
    setSettings(optimistic);
    setSaving(key);
    try {
      const saved = await updateMyNotificationSettings({ [key]: value });
      latest.current = saved;
      setSettings(saved);
    } catch (err) {
      latest.current = prev;
      setSettings(prev);
      toast.error(actionErrorMessage(err, tCard("khongLuuDuocCaiDat")));
    } finally {
      setSaving(null);
    }
  }

  if (failed) return <p role="alert" className="py-1.5 text-[12px] text-os-danger">{t("khongTaiDuocThongBao")}</p>;
  if (!settings) return <p className="py-1.5 text-[12px] text-os-muted">{t("dangTai")}</p>;
  return (
    <ul className="divide-y divide-os-line">
      {ACCOUNT_NOTIFY_ROWS.map((r) => {
        const rowId = `${id}-${r.key}`;
        const checked = r.locked ? true : settings[r.key];
        return (
          <li key={r.key} data-notification-setting={r.key} className="flex items-center justify-between gap-3 py-2">
            <span className="min-w-0">
              <span id={`${rowId}-label`} className="block text-[13px] text-os-ink">{t(`thongBao.${r.key}`)}</span>
              {r.locked && <span id={`${rowId}-hint`} className="block text-[11px] text-os-muted">{t("luonNhan")}</span>}
            </span>
            <Switch
              checked={checked}
              disabled={r.locked || saving === r.key}
              onChange={(value) => {
                if (!r.locked) void toggle(r.key, value);
              }}
              className={cn(r.locked && "opacity-60")}
              aria-labelledby={`${rowId}-label`}
              aria-describedby={r.locked ? `${rowId}-hint` : undefined}
            />
          </li>
        );
      })}
    </ul>
  );
}

/** Phím tắt (OGS-224): đúng các phím app đang chạy — danh sách ACCOUNT_MENU_SHORTCUTS (shell-ux-model.ts). */
function ShortcutRows() {
  const t = useTranslations("components.accountMenu");
  return (
    <dl className="space-y-1.5 py-1">
      {ACCOUNT_MENU_SHORTCUTS.map((row) => (
        <div key={row.key} data-shortcut={row.key} className="flex items-center justify-between gap-3 text-[13px]">
          <dt className="min-w-0 truncate text-os-ink">{t(`phim.${row.key}`)}</dt>
          <dd className="flex shrink-0 items-center gap-1 text-[11px] text-os-muted">
            {row.combos.map((combo, i) => (
              <span key={combo.join("+")} className="flex items-center gap-1">
                {i > 0 && <span>{t("phim.hoac")}</span>}
                <kbd className="rounded border border-os-line bg-os-surface px-1.5 py-0.5 font-sans text-[11px] text-os-muted">{combo.join(" ")}</kbd>
              </span>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Cài đặt công ty (CEO): Hệ thống · Quyền theo vai trò · Agent Control. */
function CompanyLinks({ close }: { close: () => void }) {
  const t = useTranslations("components.accountMenu");
  return (
    <ul className="py-0.5">
      {COMPANY_SETTINGS_LINKS.map((l) => (
        <li key={l.key}>
          <Link href={l.href} onClick={close} className="flex min-h-10 items-center rounded-md px-1.5 text-[13px] text-os-ink hover:bg-os-surface md:min-h-8">
            {t(`congTy.${l.key}`)}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Trang cũ ngoài menu V6.3 (theo quyền) + danh sách không gian. */
function OtherPages({ data, close }: { data: AccountMenuData; close: () => void }) {
  const t = useTranslations("components.sidebar");
  const pathname = usePathname();
  const activeHref = activeMenuHref(
    pathname,
    data.userMenu.flatMap((s) => s.items.filter((i) => !i.external).map((i) => i.href)),
  );
  const item = (on: boolean) =>
    cn("flex min-h-10 items-center gap-2 rounded-md px-1.5 text-[13px] md:min-h-8", on ? "font-semibold text-os-accent-ink" : "text-os-ink hover:bg-os-surface");
  return (
    <div className="py-0.5">
      {data.userMenu.map((section) => (
        <div key={section.id} className="mb-1 border-b border-os-line pb-1">
          {section.label && <p className="px-1.5 pb-0.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-os-muted">{section.label}</p>}
          {section.items.map((it) =>
            it.external ? (
              <a key={it.id} href={it.href} target={it.newTab ? "_blank" : undefined} rel="noopener noreferrer" onClick={close} className={item(false)}>
                <MenuIcon name={it.icon} className="h-4 w-4 shrink-0 text-os-muted" />
                <span className="truncate">{it.label}</span>
              </a>
            ) : (
              <Link key={it.id} href={it.href} target={it.newTab ? "_blank" : undefined} onClick={close} className={item(activeHref === it.href)}>
                <MenuIcon name={it.icon} className="h-4 w-4 shrink-0 text-os-muted" />
                <span className="truncate">{it.label}</span>
              </Link>
            ),
          )}
        </div>
      ))}
      <div className="flex items-center px-1.5 pb-0.5 pt-1">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-os-muted">{t("spaces")}</p>
        {data.canCreateSpace && (
          <Link href="/spaces/new" onClick={close} title={t("taoSpace")} aria-label={t("taoSpace")} className="ml-auto flex h-6 w-6 items-center justify-center rounded text-os-muted hover:bg-os-surface hover:text-os-ink">
            <Plus size={12} aria-hidden />
          </Link>
        )}
      </div>
      {data.spaces.map((s) => (
        <Link key={s.id} href={`/spaces/${s.id}`} onClick={close} className={item(pathname.startsWith(`/spaces/${s.id}`))}>
          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded border border-os-line text-[9px] font-semibold text-os-muted">
            {s.name.charAt(0).toUpperCase()}
          </span>
          <span className="truncate">{s.name}</span>
        </Link>
      ))}
      <Link href="/spaces" onClick={close} className={item(pathname === "/spaces")}>
        <MenuIcon name="layers" className="h-4 w-4 shrink-0 text-os-muted" />
        <span className="truncate">{t("tatCaSpace")}</span>
      </Link>
    </div>
  );
}

// ---------- Cách mở ----------

/** Menu mở gắn với đường dẫn lúc mở → đổi trang là tự đóng; bấm ra ngoài / Esc đóng. */
function usePopover() {
  const pathname = usePathname();
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpenAt(null);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpenAt(null);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return { open, ref, setOpen: (v: boolean) => setOpenAt(v ? pathname : null) };
}

const POPOVER =
  "absolute z-50 max-h-[min(75vh,640px)] w-80 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-xl border border-os-line bg-os-surface p-1.5 shadow-xl scrollbar-thin";

/**
 * Ô Account ở đáy menu trái: avatar · tên · vai trò ("Anna · CEO"); bấm mở menu nổi phía trên ô. `compact` = menu đang là cột icon
 * (chỉ còn avatar); "auto" = cột icon ở tablet, đầy đủ ở máy tính.
 */
export function AccountCell({ data, layout, onNavigate }: { data: AccountMenuData; layout: "full" | "icon" | "auto"; onNavigate?: () => void }) {
  const t = useTranslations("components.accountMenu");
  const { open, ref, setOpen } = usePopover();
  const close = () => {
    setOpen(false);
    onNavigate?.();
  };
  const text = layout === "icon" ? "hidden" : layout === "auto" ? "hidden lg:block" : "";
  return (
    <div ref={ref} data-account-cell className="relative border-t border-os-line px-3 py-2.5">
      {open && (
        <div className={cn(POPOVER, "bottom-full left-2 mb-2")}>
          <AccountMenuPanel data={data} close={close} header={layout !== "full"} />
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={t("moMenuTaiKhoan", { name: data.user.name })}
        title={`${data.user.name} · ${data.user.roleText}`}
        className={cn(
          "flex w-full items-center gap-2 rounded-lg px-1 py-1 text-left transition-colors hover:bg-os-page focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40",
          layout === "icon" && "justify-center",
          layout === "auto" && "justify-center lg:justify-start",
        )}
      >
        <UserAvatar name={data.user.name} avatarUrl={data.user.avatarUrl} className="h-8 w-8 shrink-0 rounded-full bg-os-accent-soft text-[11px] font-semibold text-os-accent-ink" />
        <span className={cn("min-w-0 flex-1", text)}>
          <span className="block truncate text-[13px] font-semibold text-os-ink">{data.user.name}</span>
          <span className="block truncate text-[11px] text-os-muted">{data.user.roleText}</span>
        </span>
        <ChevronUp size={14} className={cn("shrink-0 text-os-muted transition-transform", !open && "rotate-180", text)} aria-hidden />
      </button>
    </div>
  );
}

/**
 * Avatar ở thanh trên: điện thoại (< 768px) mở menu Account dạng sheet từ dưới lên; máy tính / tablet mở cùng menu thả xuống.
 * Nghe OPEN_ACCOUNT_EVENT (nút "Tài khoản" trong menu Trang chủ của thanh dưới) để mở sheet.
 */
export function AccountAvatarButton({ data }: { data: AccountMenuData }) {
  const t = useTranslations("components.accountMenu");
  const { open, ref, setOpen } = usePopover();
  const pathname = usePathname();
  const [sheetAt, setSheetAt] = useState<string | null>(null);
  const sheetOpen = sheetAt === pathname;

  useEffect(() => {
    const onOpen = () => setSheetAt(pathname);
    window.addEventListener(OPEN_ACCOUNT_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_ACCOUNT_EVENT, onOpen);
  }, [pathname]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => {
          if (window.matchMedia("(max-width: 767px)").matches) setSheetAt(pathname);
          else setOpen(!open);
        }}
        aria-haspopup="true"
        aria-expanded={open || sheetOpen}
        aria-label={t("moMenuTaiKhoan", { name: data.user.name })}
        title={`${data.user.name} · ${data.user.roleText}`}
        className="flex h-11 w-11 items-center justify-center rounded-full transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40 md:h-[var(--os-avatar-h)] md:w-[var(--os-avatar-h)]"
      >
        <UserAvatar
          name={data.user.name}
          avatarUrl={data.user.avatarUrl}
          className="h-8 w-8 shrink-0 rounded-full bg-os-accent-soft text-[12px] font-semibold text-os-accent-ink md:h-[var(--os-avatar-h)] md:w-[var(--os-avatar-h)] md:text-[13px]"
        />
      </button>
      {open && (
        <div className={cn(POPOVER, "right-0 top-[calc(100%+8px)]")}>
          <AccountMenuPanel data={data} close={() => setOpen(false)} header />
        </div>
      )}
      {sheetOpen && <AccountSheet data={data} onClose={() => setSheetAt(null)} />}
    </div>
  );
}

/** Sheet từ dưới lên (điện thoại): nền tối, bấm nền / ✕ / Esc / chọn mục → đóng. */
function AccountSheet({ data, onClose }: { data: AccountMenuData; onClose: () => void }) {
  const t = useTranslations("components.accountMenu");
  const ref = useFocusTrap<HTMLDivElement>({ active: true });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[70]">
      <button type="button" aria-label={t("dong")} tabIndex={-1} onClick={onClose} className="absolute inset-0 bg-black/40" />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={t("menuTaiKhoan")}
        data-account-sheet
        className="absolute inset-x-0 bottom-0 flex max-h-[88dvh] flex-col rounded-t-2xl bg-os-surface pb-[env(safe-area-inset-bottom)] shadow-2xl animate-in slide-in-from-bottom duration-200"
      >
        <div className="flex shrink-0 items-center justify-between px-3 pt-2">
          <span aria-hidden className="mx-auto h-1 w-10 rounded-full bg-os-line" />
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("dong")}
          className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-lg text-os-muted hover:bg-os-page hover:text-os-ink"
        >
          <X size={20} aria-hidden />
        </button>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 pt-2 [&_[data-account-menu]>div:first-child]:pr-12">
          <AccountMenuPanel data={data} close={onClose} header />
        </div>
      </div>
    </div>,
    document.body,
  );
}
