"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateCustomerProfile, type CustomerProfile, type CustomerProfilePatch } from "@/actions/crm-customer-profile";
import { createLeadSource } from "@/actions/crm-leads";
import { Avatar, FOCUS_RING } from "@/components/sales/customer/customer-ui";
import { InlineField, InlineSelectField } from "@/components/sales/customer/inline-field";
import { EmptyOptionAvatar, personOption } from "@/components/ui/person-option";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { DEFAULT_COUNTRY, VN_PROVINCES } from "@/lib/crm/customer-profile";
import { actionErrorMessage } from "@/lib/action-error";
import { isSubmitEnter } from "@/lib/submit-enter";

// Hồ sơ khách trên thẻ khách hàng — ProfileFields chèn vào khối "Thông tin khách hàng": Quốc gia, Tỉnh thành, Start Date,
// Người mang khách về, Điểm mạnh / Điểm yếu (sửa tại chỗ, lưu từng trường). OGS-16: bỏ ô Loại liên hệ (B2B) và thẻ
// "Vị trí (Maps)".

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
