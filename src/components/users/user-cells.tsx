"use client";

import { UserAvatar } from "@/components/ui/user-avatar";
import { avatarColor } from "@/components/goals/goal-ui";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";

// Ô của bảng quản lý user: định danh (avatar + tên + chức danh) và liên hệ (điện thoại + email) — dữ liệu người dùng tự
// cập nhật ở /profile.

interface IdentityProps {
  /** Có id → bấm avatar / tên mở thẻ hồ sơ. */
  userId?: string | null;
  name: string;
  avatarUrl?: string | null;
  jobTitle?: string | null;
}

export function UserIdentityCell({ userId, name, avatarUrl, jobTitle }: IdentityProps) {
  return (
    <UserCardTrigger userId={userId} name={name} className="flex min-w-0 items-center gap-2.5 rounded-lg">
      <UserAvatar name={name} avatarUrl={avatarUrl}
        className={`flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-bold text-white ${avatarColor(name)}`} />
      <span className="block min-w-0">
        <span className="block truncate text-[13px] font-medium text-slate-700 hover:underline">{name}</span>
        {jobTitle && <span className="block truncate text-[12px] text-slate-500">{jobTitle}</span>}
      </span>
    </UserCardTrigger>
  );
}

interface ContactProps {
  phone?: string | null;
  contactEmail?: string | null;
}

export function UserContactCell({ phone, contactEmail }: ContactProps) {
  if (!phone && !contactEmail) return <span className="text-[12px] text-slate-500">—</span>;
  return (
    <div className="space-y-0.5 text-[12px]">
      {phone && (
        <a href={`tel:${phone}`} className="block font-mono text-slate-700 hover:text-blue-600 hover:underline">{phone}</a>
      )}
      {contactEmail && (
        <a href={`mailto:${contactEmail}`} className="block max-w-[220px] truncate text-slate-600 hover:text-blue-600 hover:underline">{contactEmail}</a>
      )}
    </div>
  );
}
