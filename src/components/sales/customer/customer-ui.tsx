"use client";

import { useId, useState, useSyncExternalStore, type ReactNode } from "react";
import { toast } from "sonner";
import { UserAvatar } from "@/components/ui/user-avatar";
import { Icon } from "@/components/sales/customer/customer-icons";
import { CARD, FOCUS_RING } from "@/components/sales/customer/customer-styles";
import { useTranslations } from "next-intl";

// Primitive dùng chung của trang khách hàng (thẻ kiểu Bitrix24): avatar, tag, nút sao chép, thẻ gập/mở
// (nhớ trạng thái trong localStorage — try/catch, thiếu storage vẫn chạy).

export { BTN_OUTLINE, BTN_SOLID, CARD, FOCUS_RING } from "@/components/sales/customer/customer-styles";

const AVATAR_TONES = [
  "bg-blue-600",
  "bg-violet-600",
  "bg-emerald-600",
  "bg-amber-600",
  "bg-rose-600",
  "bg-cyan-700",
  "bg-indigo-600",
  "bg-teal-600",
] as const;

function hashOf(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/**
 * Avatar chữ cái đầu, màu cố định theo tên. `shape="square"` cho khách hàng (phân biệt với người dùng).
 * `avatarUrl` (chỉ người dùng) → ảnh đại diện; không có / tải lỗi → initials như cũ.
 */
export function Avatar({ name, size = 24, shape = "round", className = "", avatarUrl }: { name: string | null | undefined; size?: number; shape?: "round" | "square"; className?: string; avatarUrl?: string | null }) {
  const tone = AVATAR_TONES[hashOf(name ?? "?") % AVATAR_TONES.length];
  const fontSize = Math.max(9, Math.round(size * 0.38));
  return (
    <UserAvatar
      name={name}
      avatarUrl={avatarUrl}
      className={`inline-flex shrink-0 select-none items-center justify-center font-semibold text-white ${tone} ${shape === "round" ? "rounded-full" : "rounded-[28%]"} ${className}`}
      style={{ width: size, height: size, fontSize }}
    />
  );
}

const TAG_TONES = [
  "border-blue-200 bg-blue-50 text-blue-700",
  "border-violet-200 bg-violet-50 text-violet-700",
  "border-emerald-200 bg-emerald-50 text-emerald-700",
  "border-amber-200 bg-amber-50 text-amber-800",
  "border-rose-200 bg-rose-50 text-rose-700",
  "border-cyan-200 bg-cyan-50 text-cyan-800",
] as const;

export function splitTags(raw: string | null | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

export function TagChips({ tags, className = "" }: { tags: string[]; className?: string }) {
  if (tags.length === 0) return null;
  return (
    <span className={`inline-flex flex-wrap items-center gap-1 ${className}`}>
      {tags.map((t) => (
        <span key={t} className={`inline-flex h-5 items-center rounded-full border px-2 text-[11px] font-semibold ${TAG_TONES[hashOf(t.toLowerCase()) % TAG_TONES.length]}`}>
          {t}
        </span>
      ))}
    </span>
  );
}

/** Nút sao chép nhỏ (SĐT, email, địa chỉ). */
export function CopyButton({ value, label, className = "" }: { value: string; label: string; className?: string }) {
  const tr = useTranslations("components.sales.customer.customerUi");
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      toast.success(tr("daSaoChep", { value: label.toLowerCase() }));
      window.setTimeout(() => setDone(false), 1500);
    } catch {
      toast.error(tr("trinhDuyetKhongChoSao"));
    }
  }
  return (
    <button
      type="button"
      onClick={copy}
      aria-label={tr("saoChep", { value: label.toLowerCase() })}
      title={tr("saoChep", { value: label.toLowerCase() })}
      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-white hover:text-blue-600 ${FOCUS_RING} ${className}`}
    >
      <Icon name={done ? "check" : "copy"} size={12} className={done ? "text-emerald-600" : undefined} />
    </button>
  );
}

// ---- Trạng thái gập / mở của các khối, nhớ trong localStorage (1 khoá cho cả trang) ----

const SECTIONS_KEY = "ogs:customer-card:sections:v1";
type SectionPrefs = Readonly<Record<string, boolean>>;
const EMPTY_PREFS: SectionPrefs = Object.freeze({});
let prefs: SectionPrefs | null = null;
const listeners = new Set<() => void>();

function readPrefs(): SectionPrefs {
  if (prefs) return prefs;
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(SECTIONS_KEY) ?? "{}");
    prefs = parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === "boolean")) as SectionPrefs
      : EMPTY_PREFS;
  } catch {
    prefs = EMPTY_PREFS;
  }
  return prefs;
}

function writePref(id: string, open: boolean) {
  prefs = { ...readPrefs(), [id]: open };
  try {
    window.localStorage.setItem(SECTIONS_KEY, JSON.stringify(prefs));
  } catch {
    // Chế độ riêng tư / chặn storage → vẫn gập / mở được, chỉ không nhớ.
  }
  listeners.forEach((l) => l());
}

function subscribePrefs(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

const DESKTOP_QUERY = "(min-width: 1024px)";
function subscribeDesktop(cb: () => void) {
  const mq = window.matchMedia(DESKTOP_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

/**
 * Trạng thái gập / mở có nhớ. `mobileCollapsed`: chưa có lựa chọn của người dùng → gập trên màn < lg
 * (ẩn bằng CSS nên không nháy khi hydrate), mở trên desktop.
 */
export function useSectionOpen(id: string, defaultOpen = true, mobileCollapsed = false) {
  const stored = useSyncExternalStore(subscribePrefs, readPrefs, () => EMPTY_PREFS)[id];
  const isDesktop = useSyncExternalStore(subscribeDesktop, () => window.matchMedia(DESKTOP_QUERY).matches, () => true);
  const auto = stored === undefined;
  const open = auto ? (mobileCollapsed ? isDesktop : defaultOpen) : stored;
  return {
    open,
    /** Chưa chọn + gập trên mobile → để CSS quyết định (max-lg:hidden). */
    cssAuto: auto && mobileCollapsed,
    toggle: () => writePref(id, !open),
    setOpen: (next: boolean) => writePref(id, next),
  };
}

interface CollapsibleCardProps {
  id: string;
  title: string;
  icon?: ReactNode;
  /** Chữ phụ bên phải tiêu đề (đếm, tổng). */
  meta?: ReactNode;
  /** Thao tác bên phải (nằm NGOÀI nút gập). */
  action?: ReactNode;
  defaultOpen?: boolean;
  mobileCollapsed?: boolean;
  /** Ép mở (VD ?tab=info cũ). */
  forceOpen?: boolean;
  bodyClassName?: string;
  children: ReactNode;
}

export function CollapsibleCard({ id, title, icon, meta, action, defaultOpen = true, mobileCollapsed = false, forceOpen = false, bodyClassName = "px-4 pb-4 pt-1", children }: CollapsibleCardProps) {
  const { open: storedOpen, cssAuto, toggle } = useSectionOpen(id, defaultOpen, mobileCollapsed);
  const open = forceOpen || storedOpen;
  const auto = cssAuto && !forceOpen;
  const bodyId = useId();
  return (
    <section className={CARD} aria-label={title}>
      <div className="flex items-center gap-2 pr-3">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls={bodyId}
          className={`group flex min-w-0 flex-1 items-center gap-2 rounded-xl py-3 pl-4 text-left ${FOCUS_RING}`}
        >
          <Icon
            name="chevron"
            size={14}
            strokeWidth={2.2}
            className={`shrink-0 text-slate-500 transition-transform duration-150 group-hover:text-slate-700 ${auto ? "max-lg:-rotate-90" : open ? "" : "-rotate-90"}`}
          />
          {icon && <span className="shrink-0 text-slate-500">{icon}</span>}
          <h2 className="truncate text-[13px] font-semibold text-slate-800">{title}</h2>
          {meta != null && <span className="ml-auto shrink-0 text-[12px] font-medium text-slate-500">{meta}</span>}
        </button>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      <div id={bodyId} className={`${bodyClassName} ${auto ? "max-lg:hidden" : open ? "" : "hidden"}`}>
        {children}
      </div>
    </section>
  );
}

/** Khối xương (skeleton) xám. */
export function Bone({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-slate-200/70 ${className}`} />;
}
