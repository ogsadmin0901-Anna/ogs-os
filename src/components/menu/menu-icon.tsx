"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Activity, Award, BookOpen, Boxes, Briefcase, Bug, Building2, Calendar, CalendarCheck, ChartColumn, ChartLine,
  ClipboardList, Clock, CreditCard, Database, DollarSign, ExternalLink, FileText, Flag, Folder, Gauge, Globe, Handshake,
  Heart, House, Image, Kanban, Layers, LayoutDashboard, Lightbulb, Link, ListTodo, Mail, Map, MapPin, Megaphone,
  MessageSquare, Package, PanelLeft, Phone, Receipt, Rocket, Settings, Sheet, ShieldCheck, ShoppingCart, Star, Store,
  Table, Target, Trophy, Truck, UserRound, Users, Video, Wallet, Workflow, Zap, Bell, Network, Bot,
  type LucideIcon,
} from "lucide-react";
import { MENU_ICON_KEYS, type MenuIconKey } from "@/lib/menu/menu-layout";
import { useTranslations } from "next-intl";

const ICONS: Record<MenuIconKey, LucideIcon> = {
  "layout-dashboard": LayoutDashboard, "list-todo": ListTodo, calendar: Calendar, "calendar-check": CalendarCheck,
  target: Target, gauge: Gauge, workflow: Workflow, award: Award, "chart-line": ChartLine, "chart-column": ChartColumn,
  activity: Activity, users: Users, "user-round": UserRound, "shield-check": ShieldCheck, package: Package, bell: Bell,
  link: Link, "external-link": ExternalLink, "file-text": FileText, folder: Folder, star: Star, heart: Heart, house: House,
  briefcase: Briefcase, "dollar-sign": DollarSign, wallet: Wallet, receipt: Receipt, "credit-card": CreditCard,
  "shopping-cart": ShoppingCart, truck: Truck, store: Store, "building-2": Building2, phone: Phone, mail: Mail,
  "message-square": MessageSquare, megaphone: Megaphone, handshake: Handshake, bug: Bug, "clipboard-list": ClipboardList,
  "book-open": BookOpen, settings: Settings, map: Map, "map-pin": MapPin, globe: Globe, sheet: Sheet, table: Table,
  database: Database, kanban: Kanban, rocket: Rocket, zap: Zap, flag: Flag, lightbulb: Lightbulb, trophy: Trophy,
  clock: Clock, image: Image, video: Video, layers: Layers, boxes: Boxes, "panel-left": PanelLeft, network: Network, bot: Bot,
};

export function MenuIcon({ name, className = "h-[18px] w-[18px] shrink-0" }: { name: MenuIconKey; className?: string }) {
  const Icon = ICONS[name] ?? Link;
  return <Icon className={className} strokeWidth={1.6} aria-hidden />;
}

/**
 * Nút icon + bảng chọn icon (portal, định vị fixed theo nút — sidebar có overflow-hidden nên không vẽ absolute được).
 * `value` null = dùng icon mặc định (`fallback`).
 */
export function IconPicker({ value, fallback, onChange, label }: {
  value: MenuIconKey | null | undefined;
  fallback: MenuIconKey;
  onChange: (icon: MenuIconKey | null) => void;
  label: string;
}) {
  const tr = useTranslations("components.menu.menuIcon");
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const width = 256;
    const height = 260;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    const top = r.bottom + 4 + height > window.innerHeight ? Math.max(8, r.top - height - 4) : r.bottom + 4;
    setPos({ top, left });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (panelRef.current?.contains(t) || btnRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const pick = (icon: MenuIconKey | null) => {
    onChange(icon);
    setOpen(false);
    btnRef.current?.focus();
  };

  return (
    <>
      <button ref={btnRef} type="button" aria-label={label} aria-haspopup="dialog" aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-600 hover:bg-slate-200/70 focus-visible:outline-2 focus-visible:outline-blue-500">
        <MenuIcon name={value ?? fallback} className="h-4 w-4" />
      </button>
      {open && pos && createPortal(
        <div ref={panelRef} role="dialog" aria-label={label} style={{ top: pos.top, left: pos.left }}
          className="fixed z-[9999] w-64 rounded-lg border border-slate-200 bg-white p-2 shadow-xl">
          <div className="grid max-h-[200px] grid-cols-8 gap-0.5 overflow-y-auto">
            {MENU_ICON_KEYS.map((k) => {
              const selected = (value ?? fallback) === k;
              return (
                <button key={k} type="button" title={k} aria-label={k} aria-pressed={selected} onClick={() => pick(k)}
                  className={`flex h-7 w-7 items-center justify-center rounded-md ${selected ? "bg-blue-100 text-blue-700" : "text-slate-600 hover:bg-slate-100"}`}>
                  <MenuIcon name={k} className="h-4 w-4" />
                </button>
              );
            })}
          </div>
          <button type="button" onClick={() => pick(null)}
            className="mt-2 w-full rounded-md px-2 py-1.5 text-left text-[12px] text-slate-600 hover:bg-slate-100">
            {tr("dungIconMacDinh")}
          </button>
        </div>,
        document.body,
      )}
    </>
  );
}
