import Link from "next/link";
import { ListChecks, Users, Zap } from "lucide-react";
import { spaceHomeHref } from "@/lib/space-types";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { useTranslations } from "next-intl";

// Thẻ 1 space ở trang /spaces. Khung cố định để các thẻ trong lưới cao bằng nhau: đầu thẻ (icon loại · tên 1 dòng — OGS-116 bỏ
// chip mã / loại space) · mô tả 2 dòng (trống thì ẩn hẳn — OGS-321) · chân thẻ dính đáy (avatar thành viên · số thành viên /
// số việc). Màu theo loại: Scrum xanh dương, CRM xanh lá. Link phủ cả thẻ (after:inset-0) thay vì bọc thẻ trong <a> — để
// avatar thành viên là nút riêng (z-10, mở thẻ hồ sơ) mà không lồng nút trong link.

export interface SpaceCardData {
  id: string;
  name: string;
  key: string;
  type: string;
  description: string | null;
  workItemCount: number;
  members: { id: string; name: string | null; avatarUrl: string | null }[];
}

const MAX_AVATARS = 4;

const TONE = {
  CRM: { tile: "bg-emerald-50 text-emerald-600 ring-emerald-100", Icon: Users },
  SCRUM: { tile: "bg-blue-50 text-blue-600 ring-blue-100", Icon: Zap },
} as const;

export function SpaceCard({ space }: { space: SpaceCardData }) {
  const t = useTranslations("components.spaces.spaceCard");
  const tone = space.type === "CRM" ? TONE.CRM : TONE.SCRUM;
  const shown = space.members.slice(0, MAX_AVATARS);
  const extra = space.members.length - shown.length;
  const description = space.description?.trim() || null;

  return (
    <div className="group relative flex h-full flex-col rounded-xl border border-slate-200/80 bg-white p-4 shadow-none transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-[0_8px_24px_-12px_rgba(15,23,42,0.25)] has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-blue-500/50 has-[a:focus-visible]:ring-offset-2">
      <div className={`flex items-center gap-3 ${description ? "" : "mb-3"}`}>
        <span aria-hidden className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset ${tone.tile}`}>
          <tone.Icon size={18} strokeWidth={2.2} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 title={space.name} className="truncate text-[15px] font-semibold leading-5 text-slate-900 group-hover:text-blue-700">
            <Link href={spaceHomeHref(space.id)} className="after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none">
              {space.name}
            </Link>
          </h2>
        </div>
      </div>

      {/* OGS-321: chưa có mô tả thì ẩn hẳn dòng mô tả (mọi cỡ màn) — không hiện chữ "Chưa có mô tả". Thẻ cùng hàng vẫn cao bằng nhau
          (lưới kéo giãn, h-full) và chân thẻ dính đáy (mt-auto). Điện thoại: mô tả co theo nội dung (OGS-290). */}
      {description && (
        <p className="mt-3 line-clamp-2 min-h-10 text-[13px] leading-5 text-slate-600 max-[900px]:min-h-0">{description}</p>
      )}

      <div className={`mt-auto flex items-center justify-between gap-3 border-t border-slate-100 pt-3 ${description ? "max-[900px]:mt-3" : ""}`}>
        {shown.length > 0 ? (
          <div className="flex h-7 min-w-0 items-center">
            <div className="flex -space-x-1.5">
              {shown.map((member) => (
                <UserCardTrigger key={member.id} userId={member.id} name={member.name} className="relative z-10">
                  <UserAvatar
                    name={member.name}
                    avatarUrl={member.avatarUrl}
                    title={member.name ?? undefined}
                    className="h-7 w-7 rounded-full bg-slate-200 text-[10px] font-semibold text-slate-700 ring-2 ring-white"
                  />
                </UserCardTrigger>
              ))}
            </div>
            {extra > 0 && <span className="ml-1.5 text-[11px] font-medium text-slate-500">+{extra}</span>}
          </div>
        ) : (
          <span className="flex h-7 items-center text-[12px] text-slate-400">{t("chuaCoThanhVien")}</span>
        )}
        <div className="flex shrink-0 items-center gap-3 text-[12px] text-slate-500">
          <span className="inline-flex items-center gap-1" title={t("thanhVien")}>
            <Users size={13} aria-hidden className="text-slate-400" />
            <span className="tabular-nums">{space.members.length}</span>
            <span className="sr-only">{t("thanhVienB")}</span>
          </span>
          <span className="inline-flex items-center gap-1" title={t("viecDangCo")}>
            <ListChecks size={13} aria-hidden className="text-slate-400" />
            <span className="tabular-nums">{space.workItemCount}</span>
            <span className="sr-only">{t("viec")}</span>
          </span>
        </div>
      </div>
    </div>
  );
}
