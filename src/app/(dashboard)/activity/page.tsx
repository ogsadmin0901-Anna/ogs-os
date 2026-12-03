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
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Activity</h1>
        <p className="mt-1 text-[14px] text-slate-500">Recent activity across the system</p>
      </div>
      <ActivityTimeline activities={activities} />
    </div>
  );
}
