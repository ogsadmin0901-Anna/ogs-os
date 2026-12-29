import { redirect } from "next/navigation";
import { requireAuth } from "@/lib/require-auth";
import { can } from "@/lib/rbac/can";
import { creatableSpaceTypes } from "@/lib/space-types";
import { isSpaceTypeBlocked } from "@/lib/rbac/project-gate-model";
import { NewSpaceForm } from "./new-space-form";

/**
 * Tạo space mới — cần quyền toàn app "spaces.create" (ADMIN luôn có). createSpace kiểm lại ở server.
 * OGS-146: thiếu quyền "Xem Dự án & Công việc" → không có mẫu Scrum (space loại Dự án tạo xong cũng không vào được).
 */
export default async function NewSpacePage() {
  const session = await requireAuth().catch(() => null);
  if (!session) redirect("/login");
  if (!(await can(session.user.id, "spaces.create"))) redirect("/spaces");
  // OGS-355: mẫu Đơn giản ẩn khi tắt cờ SPACE_TEMPLATE_SIMPLE (quay lui).
  const allowedTypes = creatableSpaceTypes(process.env).filter((type) => !isSpaceTypeBlocked(session.user.blockedSpaceTypes, type));
  return <NewSpaceForm allowedTypes={allowedTypes} />;
}
