import Link from "next/link";
import { Plus } from "lucide-react";
import { requireAuth } from "@/lib/require-auth";
import { db } from "@/lib/db";
import { can } from "@/lib/rbac/can";
import { getSpaces } from "@/actions/spaces";
import { isHiddenSpaceType } from "@/lib/space-types";
import { SpaceCard, type SpaceCardData } from "@/components/spaces/space-card";
import { getTranslations } from "next-intl/server";

// Danh sách space (chỉ space mình là thành viên — getSpaces). Thẻ cùng một khung cố định (tên · mã + loại · mô tả 2 dòng ·
// chân thẻ thành viên + số việc) để mọi thẻ cao bằng nhau dù có / không có mô tả hay thành viên. OGS-290: điện thoại — thẻ không có
// mô tả ẩn dòng "Chưa có mô tả", thẻ co theo nội dung.

export default async function SpacesPage() {
  const t = await getTranslations("app.dashboard.spaces.page");
  const session = await requireAuth();
  // Space DISCOVERY cũ (đã ngừng — docs/discovery-removal.md) không hiện trong danh sách.
  const [spaces, canCreate] = await Promise.all([
    getSpaces().then((list) => list.filter((s) => !isHiddenSpaceType(s.type))),
    can(session.user.id, "spaces.create"),
  ]);

  const memberIds = [...new Set(spaces.flatMap((s) => s.members.map((m) => m.user.id)))];
  const avatars = memberIds.length
    ? new Map(
        (await db.user.findMany({ where: { id: { in: memberIds } }, select: { id: true, avatarUrl: true } })).map((u) => [u.id, u.avatarUrl]),
      )
    : new Map<string, string | null>();

  const cards: SpaceCardData[] = spaces.map((space) => ({
    id: space.id,
    name: space.name,
    key: space.key,
    type: space.type,
    description: space.description,
    workItemCount: space._count.workItems,
    members: space.members.map((m) => ({ id: m.user.id, name: m.user.name, avatarUrl: avatars.get(m.user.id) ?? null })),
  }));

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          {/* OGS-290: điện thoại (≤ 900px) — khung chung đã in tiêu đề "Không gian" (RouteBanner) → không in lại. Máy tính giữ như cũ. */}
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 max-[900px]:hidden">{t("spaces")}</h1>
          <p className="mt-1 text-[14px] text-slate-500 max-[900px]:mt-0">{t("khongGianLamViecBan")}</p>
        </div>
        {canCreate && (
          <Link
            href="/spaces/new"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-2"
          >
            <Plus size={16} aria-hidden />
            {t("taoSpace")}
          </Link>
        )}
      </div>

      {cards.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white/60 px-6 py-14 text-center">
          <p className="text-[14px] font-medium text-slate-700">{t("banChuaThamGiaSpace")}</p>
          <p className="mt-1 text-[13px] text-slate-500">
            {canCreate ? t("taoSpaceDauTienDe") : t("nhoOwnerCuaSpaceThem")}
          </p>
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {cards.map((space) => (
            <li key={space.id} className="min-w-0">
              <SpaceCard space={space} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
