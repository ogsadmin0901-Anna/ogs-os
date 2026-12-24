import { forbidden, redirect } from "next/navigation";
import { ActionError } from "@/lib/action-error";
import { requireSystemCeo } from "@/lib/data-hub/data-hub-access";
import { V63_HREF } from "@/lib/app-shell/v63-nav-model";

// Link cũ của "Bản đồ module & quyền" (OGS-166). OGS-183: nội dung thành tab "Quyền theo vai trò" của trang Hệ thống → chuyển sang tab
// đó. OGS-257: chỉ vai V6.3 CEO (requireSystemCeo — Admin, quyền riêng modulemap.view không đi tắt); người khác nhận màn Không có quyền
// (403) ở đây hoặc ở layout dashboard.
export default async function Page() {
  try {
    await requireSystemCeo();
  } catch (err) {
    if (err instanceof ActionError) forbidden();
    throw err;
  }
  redirect(V63_HREF.roleMatrix);
}
