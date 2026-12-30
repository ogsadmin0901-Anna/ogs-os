import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { getSpaceAccess } from "@/lib/authz";
import { SpaceTabNav } from "@/components/spaces/space-tab-nav";
import { SpacePermissionsProvider } from "@/components/spaces/space-permissions-context";
import { isFeedbackBoardSpaceKey } from "@/lib/feedback-space";
import { getIntakeCounts } from "@/actions/work-item-intake";
import { applySpaceMenuConfig, effectiveSpaceMenuConfig, parseSpaceMenuConfig, spaceFrameMenu } from "@/lib/space-menu-model";
import { isProjectSpaceType } from "@/lib/space-work-filter";
import { isId } from "@/lib/ids";
import { MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";
import { deniedRedirectHref, isSpaceTypeBlocked } from "@/lib/rbac/project-gate-model";
import { SpaceUnavailable } from "@/components/spaces/space-unavailable";
import { SettingsOnlyGuard } from "@/components/spaces/settings-only-guard";
import { enforceRouteGate } from "@/lib/rbac/forbidden";
import { PATHNAME_HEADER } from "@/lib/app-shell/request-path";
import { isSpaceSettingsPath } from "@/lib/app-shell/app-nav-model";
import { FIN_CREATOR_UI_PERMISSIONS, workItemIdOfSpacePath } from "@/lib/tasks/fin-creator-model";
import { isFinCreatorItemInSpace } from "@/lib/tasks/fin-creator-server";
import { CLIENTS_SPACE_KEY, finSpaceRedirect, spaceFrameOf } from "@/lib/spaces/space-frame-model";
import { FinSpaceRedirect } from "@/components/spaces/fin-space-redirect";

const NO_PERMISSIONS: readonly never[] = [];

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
  // OGS-166: người có vai trò V6.3 — space không tồn tại, space Dự án thiếu projects.view, space CRM thiếu clients.view → màn Không có
  // quyền ngay tại link (chuyển trang trong app; mở thẳng link đã chặn ở layout dashboard với HTTP 403). Người dùng cũ: như dưới.
  await enforceRouteGate(session.user.id, `/spaces/${spaceId}`);
  // OGS-238: trang cài đặt space (/spaces/<id>/settings…, mở từ Hệ thống → Không gian) — layout settings tự chặn: chỉ CEO / Admin hệ
  // thống, kể cả không là thành viên (người khác → Không có quyền). Ở đây không chặn theo thành viên; thanh tab tự ẩn trên trang cài đặt.
  // Đường dẫn đọc từ header middleware ghi đè (trình duyệt không giả được); không có header → coi như trang thường (chặn như cũ).
  const pathname = (await headers()).get(PATHNAME_HEADER);
  const settingsPage = isSpaceSettingsPath(pathname ?? "");
  // OGS-146: space loại Dự án mà người xem thiếu quyền "Xem Dự án & Công việc" (gõ thẳng URL / link cũ) → về Trang chủ kèm thông báo
  // "Không có quyền". Dữ liệu vẫn do từng page / action tự chặn (authz coi space này như không phải thành viên).
  if (!settingsPage && session.user.blockedSpaceTypes.length > 0 && isId(spaceId)) {
    const target = await db.space.findUnique({ where: { id: spaceId }, select: { type: true } });
    if (isSpaceTypeBlocked(session.user.blockedSpaceTypes, target?.type)) redirect(deniedRedirectHref(MY_WORK_HREF, "projects"));
  }
  // Quyền hiệu lực của vai trò → cờ UI cho mọi tab (ẩn nút ghi người xem không có quyền; server vẫn tự kiểm).
  const access = await getSpaceAccess(session, spaceId).catch((err: unknown) => {
    if (err instanceof ActionError) return null; // không phải thành viên / space không tồn tại / id lạ
    throw err;
  });
  if (!access && !settingsPage) {
    // OGS-235: nhóm Tài chính mở chi tiết việc Finance MÌNH TẠO ở space HR & FIN mình không là thành viên → chỉ trang đó (không tab, quyền
    // "sửa việc của mình"); mọi trang khác của space vẫn báo không có quyền. Dữ liệu trang tự kiểm (readableWorkItemWhere, workItemDeniedReason).
    const itemId = workItemIdOfSpacePath(pathname, spaceId);
    if (itemId && (await isFinCreatorItemInSpace(session, spaceId, itemId))) {
      return (
        <div className="space-y-4 animate-fade-in">
          <SpacePermissionsProvider spaceId={spaceId} userId={session.user.id} permissions={FIN_CREATOR_UI_PERMISSIONS}>
            {children}
          </SpacePermissionsProvider>
        </div>
      );
    }
    return <SpaceUnavailable spaceId={spaceId} />;
  }
  const space = isId(spaceId)
    ? await db.space.findUnique({ where: { id: spaceId }, select: { key: true, type: true, menuConfig: true } })
    : null;
  if (!space) return <SpaceUnavailable spaceId={spaceId} />;
  // OGS-381: space FIN (nhận theo mã — space-frame-model.ts) nằm trong khung Báo cáo & Tài chính: không thanh tab; link cũ tới trang khách
  // hàng → Khách hàng Studio (space Clients), trang danh sách khác → Báo cáo & Tài chính › Công việc. Giữ chi tiết việc + Cài đặt space.
  const finance = spaceFrameOf(space) === "finance";
  const clientsSpaceId = finance
    ? ((await db.space.findFirst({ where: { key: { equals: CLIENTS_SPACE_KEY, mode: "insensitive" }, type: "CRM" }, select: { id: true } }))?.id ?? null)
    : null;
  if (finance) {
    const target = finSpaceRedirect(pathname, spaceId, clientsSpaceId);
    if (target) redirect(target);
  }
  // Space phát triển + DISCOVERY_BOARD_SPACE_KEYS (vd Execution): tab "Discovery" là bảng Feedback riêng của space;
  // tab Discovery đề xuất US bị bỏ.
  const feedbackAsDiscovery = isFeedbackBoardSpaceKey(space.key);
  // Luật loại space trước, rồi cấu hình Cài đặt → Menu (OGS-1: ẩn + thứ tự; chỉ ẩn khỏi menu, link vẫn mở được).
  // OGS-284: space loại Dự án giữ thứ tự tab cố định Dự án > Lộ trình > Bảng > Danh sách (cấu hình chỉ còn ẩn / hiện).
  const tabs = applySpaceMenuConfig(
    spaceFrameMenu(space, feedbackAsDiscovery),
    effectiveSpaceMenuConfig(space.type, parseSpaceMenuConfig(space.menuConfig)),
  );
  // Badge tab Discovery = số US "Cần quyết định" (chỉ space SCRUM, khi tab Discovery còn trên thanh tab — OGS-284 đã ẩn). Không cộng
  // Tiếp theo / Để sau: các mục đó đã có quyết định "khi nào làm", badge chỉ báo việc đang chờ ai đó quyết định.
  const hasDiscoveryTab = tabs.some((t) => t.suffix === "/discovery");
  const intake = access && hasDiscoveryTab && space.type === "SCRUM" && !feedbackAsDiscovery ? await getIntakeCounts(spaceId).catch(() => null) : null;
  const badges: Record<string, number> = intake ? { "/discovery": intake.proposed } : {};

  return (
    // OGS-100: không còn tiêu đề tên space + 2 chip mã / loại ("CRM", "SCRUM") ở đầu trang — tiêu đề trang nằm ở banner (máy tính) /
    // thanh trên (điện thoại, kèm tên space); mã / loại space xem ở Cài đặt space.
    <div className="space-y-4 animate-fade-in">
      {/* Sub-navigation tabs */}
      {/* Không là thành viên (chỉ vào Cài đặt từ Hệ thống) → không có thanh tab việc. */}
      {/* OGS-381: space FIN không có tab nào → không có thanh tab. */}
      {access && tabs.length > 0 && <SpaceTabNav spaceId={spaceId} tabs={tabs} badges={badges} shareFilters={isProjectSpaceType(space.type)} />}

      {/* Page content */}
      {/* Trang cài đặt của CEO / Admin không là thành viên: không có quyền việc nào ở đây — layout settings cấp quyền cấu hình riêng. */}
      {/* Không là thành viên: chỉ trang cài đặt hiện được — rời /settings bằng link nội bộ (layout không render lại) → màn không mở được. */}
      <SpacePermissionsProvider spaceId={spaceId} userId={session.user.id} permissions={access?.permissions ?? NO_PERMISSIONS}>
        {access ? (
          finance ? (
            <FinSpaceRedirect spaceId={spaceId} clientsSpaceId={clientsSpaceId}>
              {children}
            </FinSpaceRedirect>
          ) : (
            children
          )
        ) : (
          <SettingsOnlyGuard spaceId={spaceId}>{children}</SettingsOnlyGuard>
        )}
      </SpacePermissionsProvider>
    </div>
  );
}
