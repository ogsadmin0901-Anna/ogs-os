"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateCustomerProfile, type CustomerProfile, type CustomerProfilePatch } from "@/actions/crm-customer-profile";
import { createLeadSource } from "@/actions/crm-leads";
import { LocationDialog } from "@/components/crm/location-dialog";
import { Icon } from "@/components/sales/customer/customer-icons";
import { Avatar, CollapsibleCard, FOCUS_RING } from "@/components/sales/customer/customer-ui";
import { InlineField, InlineSelectField } from "@/components/sales/customer/inline-field";
import { EmptyOptionAvatar, personOption } from "@/components/ui/person-option";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import {
  CONTACT_TYPES,
  DEFAULT_COUNTRY,
  VN_PROVINCES,
  contactTypeLabel,
  formatLatLng,
  googleMapsUrl,
  type ContactType,
} from "@/lib/crm/customer-profile";
import { actionErrorMessage } from "@/lib/action-error";
import { isSubmitEnter } from "@/lib/submit-enter";

// Hồ sơ khách trên thẻ khách hàng:
// · ProfileFields — chèn vào khối "Thông tin khách hàng": Loại liên hệ, Quốc gia, Tỉnh thành, Start Date, Người mang khách
//   về, Điểm mạnh / Điểm yếu (sửa tại chỗ, lưu từng trường).
// · LocationCard — "Vị trí (Maps)": bản đồ nhỏ + chọn / sửa vị trí + mở Google Maps.

/** Màu nhãn Loại liên hệ: Khách hàng xanh lá · B2B cam (EXC-2178). */
const CONTACT_TYPE_BADGE: Record<string, string> = {
  CUSTOMER: "bg-emerald-50 text-emerald-700",
  B2B: "bg-amber-50 text-amber-700",
};

const CustomerMap = dynamic(() => import("@/components/crm/customer-map").then((m) => m.CustomerMap), {
  ssr: false,
  loading: () => <div className="h-[180px] w-full animate-pulse rounded-lg bg-slate-100" />,
});

type Member = { id: string; name: string; avatarUrl?: string | null };

function useSaveProfile(customerId: string) {
  const router = useRouter();
  return async (patch: CustomerProfilePatch, okMessage = "Đã lưu") => {
    try {
      await updateCustomerProfile(customerId, patch);
      toast.success(okMessage);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không lưu được thông tin khách"));
      throw err;
    }
  };
}

export function ProfileFields({ customerId, profile, members, canEdit }: {
  customerId: string;
  profile: CustomerProfile;
  members: Member[];
  canEdit: boolean;
}) {
  const save = useSaveProfile(customerId);
  const referrer = profile.referrer;
  const memberOptions = useMemo(() => {
    const list = referrer && !members.some((m) => m.id === referrer.id) ? [referrer, ...members] : members;
    return [{ value: "", label: "Chưa gán", leading: <EmptyOptionAvatar /> }, ...list.map((m) => personOption(m))];
  }, [members, referrer]);
  const isVn = !profile.country || profile.country === DEFAULT_COUNTRY;
  const provinceOptions = useMemo(() => {
    const list: string[] = [...VN_PROVINCES];
    if (profile.province && !list.includes(profile.province)) list.unshift(profile.province);
    return [{ value: "", label: "Chưa chọn" }, ...list.map((p) => ({ value: p, label: p }))];
  }, [profile.province]);

  return (
    <>
      <InlineSelectField
        label="Loại liên hệ"
        emptyLabel="Chọn loại liên hệ"
        value={profile.contactType}
        options={CONTACT_TYPES.map((c) => ({ value: c.value, label: c.label }))}
        canEdit={canEdit}
        onSave={(v) => save({ contactType: v as ContactType })}
        renderValue={(v) => (
          <span className={`rounded-full px-2 py-0.5 text-[12px] font-semibold ${CONTACT_TYPE_BADGE[v] ?? CONTACT_TYPE_BADGE.CUSTOMER}`}>
            {contactTypeLabel(v)}
          </span>
        )}
      />
      <InlineField
        label="Quốc gia"
        emptyLabel={DEFAULT_COUNTRY}
        value={profile.country ?? ""}
        canEdit={canEdit}
        maxLength={100}
        onSave={(v) => save({ country: v || null })}
      />
      {isVn ? (
        <InlineSelectField label="Tỉnh thành" emptyLabel="Chọn tỉnh thành" value={profile.province ?? ""} options={provinceOptions} canEdit={canEdit}
          onSave={(v) => save({ province: v || null })} />
      ) : (
        <InlineField label="Tỉnh thành" emptyLabel="Thêm tỉnh / bang" value={profile.province ?? ""} canEdit={canEdit} maxLength={100}
          onSave={(v) => save({ province: v || null })} />
      )}
      <InlineField
        label="Start Date"
        emptyLabel="Chọn ngày bắt đầu"
        kind="date"
        value={profile.startDate ?? ""}
        canEdit={canEdit}
        onSave={(v) => save({ startDate: v || null })}
        renderValue={(v) => v.split("-").reverse().join("/")}
      />
      <InlineSelectField
        label="Người mang khách về"
        emptyLabel="Chọn người mang khách về"
        value={referrer?.id ?? ""}
        options={memberOptions}
        canEdit={canEdit}
        onSave={(v) => save({ referrerId: v || null })}
        renderValue={(v) => {
          const person = members.find((m) => m.id === v) ?? (referrer?.id === v ? referrer : null);
          const name = person?.name ?? "";
          return (
            <UserCardTrigger userId={v} name={name} className="inline-flex min-w-0 items-center gap-2">
              <Avatar name={name} avatarUrl={person?.avatarUrl} size={22} />
              <span className="font-medium hover:underline">{name}</span>
            </UserCardTrigger>
          );
        }}
      />
      <InlineField
        label="Điểm mạnh"
        emptyLabel="Thêm điểm mạnh"
        kind="textarea"
        maxLength={5000}
        value={profile.strengths ?? ""}
        canEdit={canEdit}
        onSave={(v) => save({ strengths: v || null })}
        renderValue={(v) => <span className="whitespace-pre-line">{v}</span>}
      />
      <InlineField
        label="Điểm yếu"
        emptyLabel="Thêm điểm yếu"
        kind="textarea"
        maxLength={5000}
        value={profile.weaknesses ?? ""}
        canEdit={canEdit}
        onSave={(v) => save({ weaknesses: v || null })}
        renderValue={(v) => <span className="whitespace-pre-line">{v}</span>}
      />
    </>
  );
}

export function LocationCard({ customerId, customerName, address, profile, canEdit }: {
  customerId: string;
  customerName: string;
  address: string | null;
  profile: CustomerProfile;
  canEdit: boolean;
}) {
  const save = useSaveProfile(customerId);
  const [open, setOpen] = useState(false);
  const point = profile.latitude != null && profile.longitude != null ? { lat: profile.latitude, lng: profile.longitude } : null;

  return (
    <CollapsibleCard
      id="location"
      title="Vị trí (Maps)"
      icon={<Icon name="pin" size={14} />}
      mobileCollapsed
      bodyClassName="px-4 pb-4 pt-0"
      action={
        canEdit ? (
          <button type="button" onClick={() => setOpen(true)} className={`rounded px-1.5 py-0.5 text-[12px] font-semibold text-blue-700 hover:bg-blue-50 ${FOCUS_RING}`}>
            {point ? "Sửa" : "Đặt vị trí"}
          </button>
        ) : undefined
      }
    >
      {point ? (
        <div className="space-y-2">
          <div className="relative">
            <CustomerMap points={[{ id: customerId, ...point, label: customerName, sub: address ?? undefined }]} className="h-[180px]" />
            {canEdit && (
              <button
                type="button"
                onClick={() => setOpen(true)}
                aria-label="Sửa vị trí trên bản đồ"
                className="absolute inset-0 z-10 cursor-pointer rounded-lg bg-transparent transition-colors hover:bg-slate-900/5"
              />
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <span className="font-mono text-slate-600">{formatLatLng(point)}</span>
            <a href={googleMapsUrl(point)} target="_blank" rel="noopener noreferrer" className="font-semibold text-blue-700 hover:underline">
              Mở Google Maps ↗
            </a>
          </div>
        </div>
      ) : (
        <p className="py-1 text-[12px] text-slate-500">
          Chưa có vị trí.{canEdit ? " Bấm “Đặt vị trí” để ghim khách trên bản đồ hoặc dán link Google Maps." : ""}
        </p>
      )}
      {open && <LocationDialog title={customerName} initial={point} defaultAddress={address} onClose={() => setOpen(false)} onSave={(v) => save({ location: v }, v ? "Đã lưu vị trí" : "Đã xoá vị trí")} />}
    </CollapsibleCard>
  );
}

/** "+ Nguồn mới · Quản lý" dưới ô Nguồn khách — chỉ người có "pipeline.manage". */
export function LeadSourceQuickActions({ spaceId }: { spaceId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  async function add() {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await createLeadSource({ spaceId, name });
      toast.success(`Đã thêm nguồn "${name.trim()}" — chọn ở ô Nguồn khách`);
      setName("");
      setOpen(false);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không thêm được nguồn"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="-mt-0.5 mb-1 flex flex-wrap items-center gap-1.5 text-[12px]">
      {open ? (
        <>
          <input
            autoFocus
            aria-label="Tên nguồn khách mới"
            value={name}
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (isSubmitEnter(e)) void add();
              if (e.key === "Escape") setOpen(false);
            }}
            placeholder="Tên nguồn mới"
            className="h-7 w-40 rounded-md border border-slate-200 px-2 outline-none focus:border-blue-500"
          />
          <button type="button" disabled={busy || !name.trim()} onClick={() => void add()} className="h-7 rounded-md bg-blue-600 px-2 font-semibold text-white disabled:opacity-50">Thêm</button>
          <button type="button" onClick={() => setOpen(false)} className="h-7 rounded-md px-1.5 text-slate-500 hover:bg-slate-100">Huỷ</button>
        </>
      ) : (
        <>
          <button type="button" onClick={() => setOpen(true)} className={`rounded px-1 font-medium text-slate-500 hover:text-blue-700 ${FOCUS_RING}`}>+ Nguồn mới</button>
          <span className="text-slate-300" aria-hidden>·</span>
          <Link href={`/spaces/${spaceId}/settings/lead-sources`} className={`rounded px-1 font-medium text-slate-500 hover:text-blue-700 ${FOCUS_RING}`}>Sửa danh mục nguồn</Link>
        </>
      )}
    </div>
  );
}
