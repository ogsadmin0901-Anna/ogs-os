import { forbidden, notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { can } from "@/lib/rbac/can";
import {
  getGoalDetail,
  getGoalFormOptions,
  getGoalOptions,
  getGoalWorkspace,
} from "@/actions/goals";
import { getGoalUpdates } from "@/actions/goal-updates";
import { getGoalEpics } from "@/actions/goal-epics";
import { getGoalNotes } from "@/actions/goal-notes";
import { GoalDetailView } from "@/components/goals/goal-detail-view";
import { BizLocaleProvider } from "@/components/ceo/biz-locale";
import { getBizLocale, loadGoalBizPanel } from "@/lib/ceo/goal-business-server";
import { requireAuth } from "@/lib/require-auth";
import { canViewGoalsUser } from "@/lib/goal-access";
import { assertId } from "@/lib/ids";

export default async function GoalDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const userId = session.user.id;
  // OGS-267: Goals chỉ CEO (canViewGoalsUser) — người khác mở thẳng link → màn Không có quyền.
  if (!(await canViewGoalsUser(userId))) forbidden();

  const [{ id }, { tab }] = await Promise.all([params, searchParams]);
  const authz = await requireAuth();
  const [goal, workspace, updates, epics, notes, { users, products }, goalOptions, canCreate, canEditOthers, business, locale] =
    await Promise.all([
      getGoalDetail(id),
      getGoalWorkspace(id),
      getGoalUpdates({ goalId: id }),
      getGoalEpics(id),
      getGoalNotes(id),
      getGoalFormOptions(),
      getGoalOptions(),
      can(userId, "goals.create"),
      can(userId, "goals.edit"),
      // OGS-78: phần Mục tiêu kinh doanh — số VND theo finance.view, dự án theo quyền xem dự án.
      loadGoalBizPanel(authz, assertId(id, "Mã goal")),
      getBizLocale(),
    ]);
  if (!goal) notFound();

  // Sửa / xoá / ghi chú: cờ của NGƯỜI XEM trên goal này (getGoalDetail, goal-rules.ts — cùng luật với server action).
  return (
    <BizLocaleProvider locale={locale}>
    <GoalDetailView
      goal={goal}
      meetings={workspace.meetings}
      actionItems={workspace.actionItems}
      attachments={workspace.attachments}
      updates={updates}
      epics={epics}
      notes={notes}
      users={users}
      products={products}
      goalOptions={goalOptions}
      initialTab={tab}
      permissions={{
        userId,
        canEditOthers,
        canEdit: goal.canEdit,
        canCreate,
        canDelete: goal.canDelete,
        canWriteNotes: goal.canWriteNotes,
      }}
      business={business}
    />
    </BizLocaleProvider>
  );
}
