import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { getSpaceAccess } from "@/lib/authz";
import { SpaceTabNav } from "@/components/spaces/space-tab-nav";
import { SpacePermissionsProvider } from "@/components/spaces/space-permissions-context";
import { isFeedbackBoardSpaceKey } from "@/lib/feedback-space";
import { getIntakeCounts } from "@/actions/work-item-intake";
import { applySpaceMenuConfig, baseSpaceMenu, parseSpaceMenuConfig } from "@/lib/space-menu-model";

export default async function SpaceLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ spaceId: string }>;
}) {
  const { spaceId } = await params;
  // Người ngoài space không thấy gì của space (docs/AUTHZ.md): không phải thành viên / space không tồn tại → 404.
  // ADMIN xem mọi space. Layout và page render SONG SONG, nên page / server action vẫn phải tự kiểm quyền dữ liệu
  // của mình — guard này chỉ chặn phần hiển thị của mọi trang dưới /spaces/[spaceId].
  const session = await requireAuth();
  // Quyền hiệu lực của vai trò → cờ UI cho mọi tab (ẩn nút ghi người xem không có quyền; server vẫn tự kiểm).
  const access = await getSpaceAccess(session, spaceId).catch((err: unknown) => {
    if (err instanceof ActionError) return null; // không phải thành viên / space không tồn tại / id lạ
    throw err;
  });
  if (!access) notFound();
  const space = await db.space.findUnique({ where: { id: spaceId }, select: { name: true, key: true, type: true, menuConfig: true } });
  if (!space) notFound();
  // Space phát triển + DISCOVERY_BOARD_SPACE_KEYS (vd Execution): tab "Discovery" là bảng Feedback riêng của space;
  // tab Discovery đề xuất US bị bỏ.
  const feedbackAsDiscovery = isFeedbackBoardSpaceKey(space.key);
  // Luật loại space trước, rồi cấu hình Cài đặt → Menu (OGS-1: ẩn + thứ tự; chỉ ẩn khỏi menu, link vẫn mở được).
  const tabs = applySpaceMenuConfig(baseSpaceMenu(space.type, feedbackAsDiscovery), parseSpaceMenuConfig(space.menuConfig));
  // Badge tab Discovery = số US "Cần quyết định" (chỉ space SCRUM). Không cộng Tiếp theo / Để sau: các mục đó đã có
  // quyết định "khi nào làm", badge chỉ báo việc đang chờ ai đó quyết định.
  const intake = space.type === "SCRUM" && !feedbackAsDiscovery ? await getIntakeCounts(spaceId).catch(() => null) : null;
  const badges: Record<string, number> = intake ? { "/discovery": intake.proposed } : {};

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Space header */}
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          {space.name}
        </h1>
        <span className="inline-flex shrink-0 items-center rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
          {space.key}
        </span>
        <span className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
          space.type === "CRM" ? "border-green-200 bg-green-50 text-green-700" : "border-blue-200 bg-blue-50 text-blue-700"
        }`}>
          {space.type}
        </span>
      </div>

      {/* Sub-navigation tabs */}
      <SpaceTabNav spaceId={spaceId} tabs={tabs} badges={badges} />

      {/* Page content */}
      <SpacePermissionsProvider spaceId={spaceId} userId={session.user.id} permissions={access.permissions}>
        {children}
      </SpacePermissionsProvider>
    </div>
  );
}
