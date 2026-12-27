"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { deleteCustomer } from "@/actions/crm";
import type { Customer360 } from "@/actions/crm-customer-360";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Icon, type IconName } from "@/components/sales/customer/customer-icons";
import { CustomerEditDialog } from "@/components/sales/customer/customer-edit-dialog";
import { requestCompose } from "@/components/sales/customer/composer-bus";
import type { ComposerMode } from "@/components/sales/customer/customer-tabs";
import { actionErrorMessage, localizeActionText } from "@/lib/action-error";
import { useTranslations } from "next-intl";

// Menu "•••" ở đầu thẻ khách: ghi hoạt động / việc cần làm / bình luận (mở khung soạn), sửa thông tin (popup),
// sao chép liên kết, xoá khách (OGS-322: chỉ CEO V6.3 — customerPermissions.delete).

interface MenuItem {
  key: string;
  label: string;
  icon: IconName;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  title?: string;
}

export function CustomerActionsMenu({ spaceId, data, members }: { spaceId: string; data: Customer360; members: { id: string; name: string; avatarUrl?: string | null }[] }) {
  const t = useTranslations("components.sales.customer.customerActionsMenu");
  const router = useRouter();
  const c = data.customer;
  const base = `/spaces/${spaceId}/customers/${c.id}`;
  const [open, setOpen] = useState(false);
  const [alignLeft, setAlignLeft] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const compose = (mode: ComposerMode) => () => {
    if (!requestCompose(mode)) router.push(`${base}?compose=${mode}`, { scroll: false });
  };
  const perms = data.customerPermissions;
  // Ghi hoạt động / việc cần làm: quyền sửa khách này (customerPermissions.edit); bình luận: "comment.create".
  const composeItems: MenuItem[] = [
    ...(perms.edit
      ? [
          { key: "activity", label: t("ghiHoatDong"), icon: "phone" as const, onSelect: compose("activity") },
          { key: "todo", label: t("themViecCanLam"), icon: "todo" as const, onSelect: compose("todo") },
        ]
      : []),
    ...(perms.comment ? [{ key: "comment", label: t("vietBinhLuan"), icon: "comment" as const, onSelect: compose("comment") }] : []),
  ];
  const items: (MenuItem | "sep")[] = [
    ...composeItems,
    ...(composeItems.length > 0 ? ["sep" as const] : []),
    ...(data.customerPermissions.edit ? [{ key: "edit", label: t("suaThongTin"), icon: "pencil" as const, onSelect: () => setEditing(true) }] : []),
    {
      key: "link",
      label: t("saoChepLienKet"),
      icon: "link",
      onSelect: () => {
        navigator.clipboard
          .writeText(`${window.location.origin}${base}`)
          .then(() => toast.success(t("daSaoChepLienKet")))
          .catch(() => toast.error(t("trinhDuyetKhongChoSao")));
      },
    },
    ...(data.customerPermissions.delete
      ? [
          "sep" as const,
          {
            key: "delete",
            label: t("xoaKhachHang"),
            icon: "trash" as const,
            danger: true,
            onSelect: () => setConfirmDelete(true),
          },
        ]
      : []),
  ];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not([disabled])')?.focus();
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function toggle() {
    if (!open) {
      const rect = triggerRef.current?.getBoundingClientRect();
      setAlignLeft(!!rect && rect.right < 240);
    }
    setOpen((o) => !o);
  }

  function onMenuKey(e: KeyboardEvent<HTMLDivElement>) {
    const list = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])') ?? []);
    const idx = list.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = e.key === "ArrowDown" ? (idx + 1) % list.length : (idx - 1 + list.length) % list.length;
      list[next]?.focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      list[e.key === "Home" ? 0 : list.length - 1]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  }

  async function remove() {
    setDeleting(true);
    try {
      // OGS-322: chỉ CEO V6.3; khách có dữ liệu liên quan → máy chủ không xoá, báo số lượng.
      const result = await deleteCustomer(c.id);
      if (result.status === "blocked") {
        toast.error(localizeActionText(result.message), { duration: 10000 });
        setDeleting(false);
        setConfirmDelete(false);
        return;
      }
      toast.success(t("daXoaKhach", { name: c.name }));
      router.push(`/spaces/${spaceId}/customers`);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongXoaDuocKhachHang")));
      setDeleting(false);
      setConfirmDelete(false);
    }
  }

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("thaoTacKhac")}
        title={t("thaoTacKhac")}
        className={`inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 shadow-[0_1px_1px_rgba(15,23,42,0.04)] transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${open ? "border-slate-300 bg-slate-50 text-slate-900" : ""}`}
      >
        <Icon name="more" size={16} strokeWidth={2.4} />
      </button>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={t("thaoTacVoiKhachHang")}
          onKeyDown={onMenuKey}
          className={`absolute top-full z-40 mt-1.5 w-56 origin-top rounded-lg border border-slate-200 bg-white p-1 shadow-lg shadow-slate-900/10 ${alignLeft ? "left-0" : "right-0"}`}
        >
          {items.map((it, i) =>
            it === "sep" ? (
              <div key={`sep-${i}`} role="separator" className="my-1 h-px bg-slate-100" />
            ) : (
              <MenuButton
                key={it.key}
                item={it}
                onSelect={() => {
                  setOpen(false);
                  it.onSelect();
                }}
              />
            ),
          )}
        </div>
      )}
      {editing && <CustomerEditDialog spaceId={spaceId} customer={c} members={members} canReassign={perms.reassign} onClose={() => setEditing(false)} />}
      <ConfirmDialog
        open={confirmDelete}
        variant="danger"
        title={t("xoaKhachHang2", { name: c.name })}
        description={t("binhLuanHoatDongVa")}
        confirmLabel={deleting ? t("dangXoa") : t("xoaKhachHang")}
        cancelLabel={t("khongXoa")}
        onConfirm={() => void remove()}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}

function MenuButton({ item, onSelect }: { item: MenuItem; onSelect: () => void }): ReactNode {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={item.disabled}
      title={item.title}
      onClick={onSelect}
      className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] font-medium outline-none transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        item.danger ? "text-red-600 hover:bg-red-50 focus:bg-red-50" : "text-slate-700 hover:bg-slate-100 focus:bg-slate-100"
      }`}
    >
      <Icon name={item.icon} size={15} className={`shrink-0 ${item.danger ? "text-red-500" : "text-slate-500"}`} />
      <span className="min-w-0">
        {item.label}
        {item.disabled && item.title && <span className="block text-[11px] font-normal leading-4 text-slate-500">{item.title}</span>}
      </span>
    </button>
  );
}
