import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { can } from "@/lib/rbac/can";
import { getGoalFormOptions, getGoalOptions, getGoalTree } from "@/actions/goals";
import { GoalList } from "@/components/goals/goal-list";

type SearchParams = { create?: string; q?: string; owner?: string; status?: string; product?: string; quarter?: string };

export default async function GoalsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  if (!(await can(session.user.id, "goals.view"))) redirect("/calendar");

  const [sp, tree, goalOptions, { users, products }, canCreate, canEditOthers] = await Promise.all([
    searchParams,
    getGoalTree(),
    getGoalOptions(),
    getGoalFormOptions(),
    can(session.user.id, "goals.create"),
    can(session.user.id, "goals.edit"),
  ]);

  return (
    <div className="animate-fade-in">
      <GoalList
        nodes={tree}
        users={users}
        products={products}
        goalOptions={goalOptions}
        currentUserId={session.user.id}
        // Sửa / xoá từng goal: cờ canEdit / canDelete trên từng node (getGoalTree, goal-rules.ts).
        // goals.edit (ADMIN luôn có) = sửa goal của người khác → kiểm duyệt update của người khác trong popup KR.
        canEditOthers={canEditOthers}
        canCreate={canCreate}
        openCreate={sp.create === "1"}
        initialFilters={{
          query: sp.q ?? "",
          // "me" = chính mình (link "Xem tất cả" từ Home)
          ownerId: sp.owner === "me" ? session.user.id : sp.owner || "all",
          status: sp.status || "all",
          productId: sp.product || "all",
          quarter: sp.quarter || "all",
        }}
      />
    </div>
  );
}
