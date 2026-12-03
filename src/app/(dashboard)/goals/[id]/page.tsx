import { notFound, redirect } from "next/navigation";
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
  if (!(await can(userId, "goals.view"))) redirect("/calendar");

  const [{ id }, { tab }] = await Promise.all([params, searchParams]);
  const [goal, workspace, updates, epics, notes, { users, products }, goalOptions, canCreate, canEditOthers] =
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
    ]);
  if (!goal) notFound();

  // Sửa / xoá / ghi chú: cờ của NGƯỜI XEM trên goal này (getGoalDetail, goal-rules.ts — cùng luật với server action).
  return (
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
    />
  );
}
