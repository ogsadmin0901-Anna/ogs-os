import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { can } from "@/lib/rbac/can";
import { getRecentActivity } from "@/actions/activity";
import { ActivityTimeline } from "@/components/activity-timeline";

export default async function ActivityPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  // RBAC: cần activity.view (admin bypass).
  if (!(await can(session.user.id, "activity.view"))) redirect("/calendar");

  const activities = await getRecentActivity(50);

  return (
    <div className="mx-auto max-w-3xl space-y-6 animate-fade-in">
      {/* OGS-321: tiêu đề do khung chung in — trang chỉ giữ dòng mô tả. */}
      <p data-page-subtitle className="text-[14px] text-slate-500">Recent activity across the system</p>
      <ActivityTimeline activities={activities} />
    </div>
  );
}
