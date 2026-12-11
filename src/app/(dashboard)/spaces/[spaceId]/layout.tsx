import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { getSpaceAccess } from "@/lib/authz";
import { SpaceTabNav } from "@/components/spaces/space-tab-nav";
import { SpacePermissionsProvider } from "@/components/spaces/space-permissions-context";
import { isFeedbackBoardSpaceKey } from "@/lib/feedback-space";
import { getIntakeCounts } from "@/actions/work-item-intake";
import { applySpaceMenuConfig, baseSpaceMenu, parseSpaceMenuConfig } from "@/lib/space-menu-model";
import { SpaceUnavailable } from "@/components/spaces/space-unavailable";

export default async function SpaceLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ spaceId: string }>;
}) {
  const { spaceId } = await params;
  // Người ngoài space không thấy gì của space (docs/AUTHZ.md): không phải thành viên / space không tồn tại → trang báo chung
  // "không có quyền hoặc không còn tồn tại" + nút Về Việc của tôi (OGS-149 — thay 404; link dự án đã chuyển space → tự chuyển).
  // KHÔNG render children: nội dung trang không tới người ngoài. ADMIN xem mọi space. Layout và page render SONG SONG, nên page /
  // server action vẫn phải tự kiểm quyền dữ liệu của mình — guard này chỉ chặn phần hiển thị của mọi trang dưới /spaces/[spaceId].
  const session = await requireAuth();
  // Quyền hiệu lực của vai trò → cờ UI cho mọi tab (ẩn nút ghi người xem không có quyền; server vẫn tự kiểm).
  const access = await getSpaceAccess(session, spaceId).catch((err: unknown) => {
    if (err instanceof ActionError) return null; // không phải thành viên / space không tồn tại / id lạ
    throw err;
  });
  if (!access) return <SpaceUnavailable spaceId={spaceId} />;
  const space = await db.space.findUnique({ where: { id: spaceId }, select: { key: true, type: true, menuConfig: true } });
  if (!space) return <SpaceUnavailable spaceId={spaceId} />;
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
    // OGS-100: không còn tiêu đề tên space + 2 chip mã / loại ("CRM", "SCRUM") ở đầu trang — tiêu đề trang nằm ở banner (máy tính) /
    // thanh trên (điện thoại, kèm tên space); mã / loại space xem ở Cài đặt space.
    <div className="space-y-4 animate-fade-in">
      {/* Sub-navigation tabs */}
      <SpaceTabNav spaceId={spaceId} tabs={tabs} badges={badges} />

      {/* Page content */}
      <SpacePermissionsProvider spaceId={spaceId} userId={session.user.id} permissions={access.permissions}>
        {children}
      </SpacePermissionsProvider>
    </div>
  );
}
