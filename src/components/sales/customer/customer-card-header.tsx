"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateCustomer } from "@/actions/crm";
import type { Customer360 } from "@/actions/crm-customer-360";
import { formatVnDate } from "@/components/sales/customer/customer-format";
import { CreateCustomerProjectDialog } from "@/components/sales/customer/customer-project-dialog";
import { Icon } from "@/components/sales/customer/customer-icons";
import { Avatar, BTN_OUTLINE, CARD, CopyButton, FOCUS_RING, TagChips, splitTags } from "@/components/sales/customer/customer-ui";
import { CUSTOMER_CARD_HEADER_ID } from "@/components/sales/customer/customer-tabs";
import { CustomerActionsMenu } from "@/components/sales/customer/customer-actions-menu";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { actionErrorMessage } from "@/lib/action-error";
import { profileStatusLabelKey } from "@/lib/crm/customer-catalog-model";
import { StatusChip } from "@/components/crm/status-chip";
import { useTranslations } from "next-intl";

// Đầu thẻ khách hàng (kiểu Bitrix24): avatar lớn, tên sửa tại chỗ, công ty · PIC · khách từ · tags, chip liên hệ
// (gọi / email / bản đồ + sao chép), thao tác: Tạo dự án (OGS-142 — nút tạo duy nhất của hồ sơ, tạo Dự án PRJ) · menu •••.

export interface CustomerCardHeaderProps {
  spaceId: string;
  data: Customer360;
  members: { id: string; name: string; avatarUrl?: string | null }[];
  /** Trạng thái hồ sơ (Pipeline Stage — OGS-57); null = chưa có. */
  status?: string | null;
  /** Màu chip trạng thái (OGS-124); null = chưa chọn màu → slate. */
  statusColor?: string | null;
}

export function CustomerCardHeader({ spaceId, data, members, status = null, statusColor = null }: CustomerCardHeaderProps) {
  const t = useTranslations("components.sales.customer.customerCardHeader");
  const tlProfileStatus = useTranslations("common.profileStatusName");
  const statusKey = status ? profileStatusLabelKey(status) : null;
  const c = data.customer;
  const [projectOpen, setProjectOpen] = useState(false);
  const tags = splitTags(c.tags);

  return (
    <div className="space-y-2">
      <Link
        href={`/spaces/${spaceId}/customers`}
        className={`inline-flex items-center gap-1 rounded text-[13px] font-medium text-slate-600 transition-colors hover:text-blue-600 ${FOCUS_RING}`}
      >
        <Icon name="back" size={14} strokeWidth={2} /> {t("danhSachKhachHang")}
      </Link>
      <header id={CUSTOMER_CARD_HEADER_ID} className={`${CARD} px-4 py-4 sm:px-5`}>
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start">
          <div className="flex min-w-0 flex-1 gap-3.5 sm:gap-4">
            <span className="hidden sm:block">
              <Avatar name={c.name} size={56} shape="square" className="shadow-sm ring-4 ring-slate-50" />
            </span>
            <span className="sm:hidden">
              <Avatar name={c.name} size={44} shape="square" className="shadow-sm ring-4 ring-slate-50" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <EditableName customerId={c.id} name={c.name} canEdit={data.customerPermissions.edit} />
                <TagChips tags={tags} />
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-slate-600 sm:gap-x-2">
                {c.company && (
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <Icon name="building" size={13} className="shrink-0 text-slate-500" />
                    <span className="truncate font-medium text-slate-700">{c.company}</span>
                  </span>
                )}
                {c.company && <Dot />}
                {c.owner ? (
                  <UserCardTrigger userId={c.owner.id} name={c.owner.name}>
                    <span className="inline-flex items-center gap-1.5" title={t("nguoiPhuTrach")}>
                      <Avatar name={c.owner.name} avatarUrl={c.owner.avatarUrl} size={18} />
                      <span className="text-slate-700 hover:underline">{c.owner.name}</span>
                    </span>
                  </UserCardTrigger>
                ) : (
                  <span className="inline-flex items-center gap-1.5" title={t("nguoiPhuTrach")}>
                    <Icon name="user" size={13} className="text-slate-500" />
                    <span className="text-slate-500">{t("chuaGanPIC")}</span>
                  </span>
                )}
                <Dot />
                <span className="text-slate-500">{t("khachTu", { value: formatVnDate(c.createdAt) })}</span>
              </p>
              {/* OGS-58: mã khách + trạng thái hiện ở mọi tab của hồ sơ. */}
              <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
                <span className="inline-flex items-center gap-1.5" title={t("maDoHeThongCap")}>
                  <span className="text-slate-500">{t("maKH")}</span>
                  {c.code ? <span className="font-mono font-semibold text-slate-800">{c.code}</span> : <span className="text-slate-400">{t("chuaCo")}</span>}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="text-slate-500">{t("trangThai")}</span>
                  {status ? (
                    <StatusChip color={statusColor} size="sm">{statusKey ? tlProfileStatus(statusKey) : status}</StatusChip>
                  ) : (
                    <span className="text-slate-400">{t("chuaCo")}</span>
                  )}
                </span>
              </p>
              <ContactChips phone={c.phone} email={c.email} address={c.address} />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 xl:justify-end">
            {data.customerPermissions.createProject && (
              <button type="button" className={BTN_OUTLINE} onClick={() => setProjectOpen(true)}>
                <Icon name="todo" size={14} className="text-indigo-600" /> {t("taoDuAn")}
              </button>
            )}
            <CustomerActionsMenu spaceId={spaceId} data={data} members={members} />
          </div>
        </div>
      </header>
      {projectOpen && (
        <CreateCustomerProjectDialog
          spaceId={spaceId}
          customerId={c.id}
          customerName={c.name}
          ownerId={c.owner?.id ?? null}
          members={members}
          onClose={() => setProjectOpen(false)}
        />
      )}
    </div>
  );
}

function Dot() {
  return <span className="hidden text-slate-400 sm:inline" aria-hidden>•</span>;
}

const CHIP = "inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 pl-2.5 pr-0.5 text-[12px] text-slate-700";

function ContactChips({ phone, email, address }: { phone: string | null; email: string | null; address: string | null }) {
  const t = useTranslations("components.sales.customer.customerCardHeader");
  if (!phone && !email && !address) {
    return <p className="mt-2.5 text-[12px] text-slate-500">{t("chuaCoThongTinLien")}</p>;
  }
  return (
    <ul className="mt-2.5 flex flex-wrap gap-1.5" aria-label={t("lienHe")}>
      {phone && (
        <li className={CHIP}>
          <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className={`inline-flex min-w-0 items-center gap-1.5 rounded font-semibold text-slate-800 hover:text-blue-700 ${FOCUS_RING}`} title={t("goiDien")}>
            <Icon name="phone" size={12} className="shrink-0 text-emerald-600" />
            <span className="truncate tabular-nums">{phone}</span>
          </a>
          <CopyButton value={phone} label={t("soDienThoai")} />
        </li>
      )}
      {email && (
        <li className={CHIP}>
          <a href={`mailto:${email}`} className={`inline-flex min-w-0 items-center gap-1.5 rounded hover:text-blue-700 ${FOCUS_RING}`} title={t("guiEmail")}>
            <Icon name="mail" size={12} className="shrink-0 text-sky-600" />
            <span className="truncate">{email}</span>
          </a>
          <CopyButton value={email} label={t("email")} />
        </li>
      )}
      {address && (
        <li className={`${CHIP} min-w-0`}>
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex min-w-0 items-center gap-1.5 rounded hover:text-blue-700 ${FOCUS_RING}`}
            title={t("moBanDo")}
          >
            <Icon name="pin" size={12} className="shrink-0 text-rose-600" />
            <span className="truncate">{address}</span>
          </a>
          <CopyButton value={address} label={t("diaChi")} />
        </li>
      )}
    </ul>
  );
}

/** Tên khách — bấm bút chì (hoặc tên) để sửa; Enter lưu, Esc huỷ. */
function EditableName({ customerId, name, canEdit }: { customerId: string; name: string; canEdit: boolean }) {
  const t = useTranslations("components.sales.customer.customerCardHeader");
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const [saving, setSaving] = useState(false);
  const [local, setLocal] = useState<{ value: string; base: string } | null>(null);
  const shown = local && local.base === name ? local.value : name;
  // Esc → bỏ qua lần blur ngay sau đó (ô bị gỡ khỏi DOM có thể bắn blur).
  const skipBlur = useRef(false);

  async function commit() {
    if (skipBlur.current || saving) return;
    const next = draft.trim();
    if (!next) {
      toast.error(t("tenKhachHangKhongDuoc"));
      return;
    }
    if (next === shown) return setEditing(false);
    setSaving(true);
    try {
      await updateCustomer(customerId, { name: next });
      setLocal({ value: next, base: name });
      setEditing(false);
      toast.success(t("daDoiTenKhachHang"));
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongDoiDuocTen")));
    } finally {
      setSaving(false);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      void commit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      skipBlur.current = true;
      setEditing(false);
    }
  }

  if (editing) {
    return (
      <div className="flex w-full flex-wrap items-center gap-2">
        <input
          autoFocus
          value={draft}
          maxLength={200}
          disabled={saving}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => void commit()}
          aria-label={t("tenKhachHang")}
          className="h-10 min-w-0 flex-1 rounded-md border border-blue-400 bg-white px-2.5 text-[20px] font-bold tracking-tight text-slate-900 outline-none ring-2 ring-blue-500/15"
        />
        <span className="text-[12px] text-slate-500">{t("enterLuuEscHuy")}</span>
      </div>
    );
  }
  return (
    <div className="group flex min-w-0 items-center gap-1.5">
      <h1 className="min-w-0 break-words text-[20px] font-bold leading-7 tracking-tight text-slate-900 sm:text-[22px]">{shown}</h1>
      {canEdit && (
        <button
          type="button"
          onClick={() => {
            skipBlur.current = false;
            setDraft(shown);
            setEditing(true);
          }}
          aria-label={t("doiTenKhachHang")}
          title={t("doiTenKhachHang")}
          className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 transition-[opacity,colors] hover:bg-slate-100 hover:text-blue-600 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 focus-visible:opacity-100 ${FOCUS_RING}`}
        >
          <Icon name="pencil" size={14} />
        </button>
      )}
    </div>
  );
}
