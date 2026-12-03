"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { Lock, Pencil, RotateCcw } from "lucide-react";
import { MenuIcon } from "@/components/menu/menu-icon";
import { MenuLayoutEditor } from "@/components/menu/menu-layout-editor";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { saveMyMenu, resetMyMenu } from "@/actions/menus";
import { actionErrorMessage } from "@/lib/action-error";
import { activeMenuHref, type MenuLayout, type MenuSource, type ResolvedMenuSection } from "@/lib/menu/menu-layout";
import { useLocale } from "@/components/locale-provider";
import type { TranslationKey } from "@/lib/i18n";

// Khối menu chính của sidebar (QMSDEV-14): vẽ bố cục đã ghép + chế độ "Tuỳ chỉnh menu" ngay trong sidebar.

const NAV_I18N_MAP: Record<string, TranslationKey> = {
  Dashboard: "dashboard",
  Quality: "quality",
  Users: "users",
  Products: "products",
};

export interface SidebarMenuData {
  sections: ResolvedMenuSection[];
  /** Bố cục để tự sửa (đã bỏ trang không có quyền). */
  editable: MenuLayout;
  source: MenuSource;
  locked: boolean;
  profileName: string | null;
}

export function SidebarMenu({ menu, collapsed, onEditingChange }: {
  menu: SidebarMenuData;
  collapsed: boolean;
  onEditingChange: (editing: boolean) => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useLocale();
  const [draft, setDraft] = useState<MenuLayout | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [pending, startTransition] = useTransition();

  const internalHrefs = menu.sections.flatMap((s) => s.items.filter((i) => !i.external).map((i) => i.href));
  const active = activeMenuHref(pathname, internalHrefs);

  const startEdit = () => {
    setDraft(structuredClone(menu.editable));
    onEditingChange(true);
  };
  const stopEdit = () => {
    setDraft(null);
    onEditingChange(false);
  };
  const save = () =>
    startTransition(async () => {
      try {
        await saveMyMenu(draft);
        toast.success("Đã lưu menu của bạn");
        stopEdit();
        router.refresh();
      } catch (e) {
        toast.error(actionErrorMessage(e, "Không lưu được menu"));
      }
    });
  const reset = () =>
    startTransition(async () => {
      try {
        await resetMyMenu();
        toast.success("Đã khôi phục menu mặc định");
        setConfirmReset(false);
        stopEdit();
        router.refresh();
      } catch (e) {
        toast.error(actionErrorMessage(e, "Không khôi phục được menu"));
      }
    });

  if (draft && !collapsed) {
    return (
      <div className="pb-2">
        <div className="mb-2 flex items-center justify-between px-1 pt-1">
          <span className="text-[12px] font-semibold text-slate-700">Tuỳ chỉnh menu</span>
          {menu.source === "personal" && (
            <button type="button" onClick={() => setConfirmReset(true)} disabled={pending}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-slate-500 hover:bg-slate-100 hover:text-slate-700">
              <RotateCcw className="h-3 w-3" /> Mặc định
            </button>
          )}
        </div>
        <MenuLayoutEditor value={draft} onChange={setDraft} compact />
        <div className="sticky bottom-0 mt-2 flex gap-1.5 bg-gradient-to-t from-slate-50 via-slate-50 to-transparent pt-2">
          <button type="button" onClick={save} disabled={pending}
            className="h-8 flex-1 rounded-md bg-blue-600 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
            {pending ? "Đang lưu…" : "Lưu"}
          </button>
          <button type="button" onClick={stopEdit} disabled={pending}
            className="h-8 rounded-md px-3 text-[12px] font-medium text-slate-600 hover:bg-slate-100">
            Huỷ
          </button>
        </div>
        <ConfirmDialog open={confirmReset} title="Khôi phục menu mặc định?"
          description={`Bỏ menu bạn đã tự sắp xếp, quay về ${menu.profileName ? `profile "${menu.profileName}"` : "menu mặc định"}.`}
          confirmLabel="Khôi phục" cancelLabel="Huỷ" busy={pending} onConfirm={reset} onCancel={() => setConfirmReset(false)} />
      </div>
    );
  }

  return (
    <div className="group/menu">
      {menu.sections.map((section, si) => (
        <div key={section.id} className={si > 0 ? "mt-3" : ""}>
          {section.label && !collapsed && (
            <div className="mb-1 px-3 pt-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">{section.label}</div>
          )}
          {collapsed && si > 0 && <div className="mx-auto my-2 h-px w-6 bg-slate-200" />}
          <div className="space-y-0.5">
            {section.items.map((item) => {
              const isActive = !item.external && item.href === active;
              const i18nKey = NAV_I18N_MAP[item.label];
              const label = i18nKey ? t(i18nKey) : item.label;
              const cls = `group relative flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors duration-200 ${
                isActive ? "bg-blue-50 text-blue-700 font-semibold" : "text-slate-700 hover:bg-slate-100/70 hover:text-slate-900"
              } ${collapsed ? "justify-center px-0" : ""}`;
              const inner = (
                <>
                  <div className={`absolute left-0 top-1/2 w-[3px] -translate-y-1/2 rounded-r-full bg-blue-600 transition-[height,opacity] duration-200 ${isActive ? "h-4 opacity-100" : "h-0 opacity-0"}`} />
                  <MenuIcon name={item.icon} />
                  {!collapsed && <span className="min-w-0 truncate">{label}</span>}
                </>
              );
              // Tab mới hoặc link ngoài → <a> thường; trang trong app mở tại chỗ → next/link (điều hướng client).
              return item.newTab || item.external ? (
                <a key={item.id} href={item.href} title={collapsed ? label : item.href} className={cls}
                  aria-current={isActive ? "page" : undefined}
                  {...(item.newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                  {inner}
                  {!collapsed && item.newTab && <span className="ml-auto text-[11px] text-slate-400" aria-label="(mở tab mới)">↗</span>}
                </a>
              ) : (
                <Link key={item.id} href={item.href} title={collapsed ? label : undefined} className={cls} aria-current={isActive ? "page" : undefined}>
                  {inner}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
      {!collapsed && (
        menu.locked ? (
          <div className="mt-1 flex items-center gap-1.5 px-3 py-1 text-[11px] text-slate-400" title="Admin đã khoá menu của nhóm bạn">
            <Lock className="h-3 w-3" /> Menu do admin thiết lập
          </div>
        ) : (
          <button type="button" onClick={startEdit}
            className="mt-1 flex w-full items-center gap-1.5 rounded-lg px-3 py-1 text-[11px] font-medium text-slate-400 opacity-0 transition-opacity hover:bg-slate-100/70 hover:text-slate-600 focus-visible:opacity-100 group-hover/menu:opacity-100">
            <Pencil className="h-3 w-3" /> Tuỳ chỉnh menu
          </button>
        )
      )}
    </div>
  );
}
