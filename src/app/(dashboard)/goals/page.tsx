import { forbidden, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { can } from "@/lib/rbac/can";
import { getGoalFormOptions, getGoalOptions, getGoalTree } from "@/actions/goals";
import { GoalList } from "@/components/goals/goal-list";
import { requireAuth } from "@/lib/require-auth";
import { canViewGoalsUser } from "@/lib/goal-access";
import { getBizLocale, loadBizFormContext } from "@/lib/ceo/goal-business-server";
import { BizLocaleProvider } from "@/components/ceo/biz-locale";

type SearchParams = { create?: string; business?: string; q?: string; owner?: string; status?: string; product?: string; quarter?: string };

export default async function GoalsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  // OGS-267: Goals chỉ CEO (canViewGoalsUser) — người khác mở thẳng link → màn Không có quyền.
  if (!(await canViewGoalsUser(session.user.id))) forbidden();

  const authz = await requireAuth();
  const [sp, tree, goalOptions, { users, products }, canCreate, canEditOthers, biz, locale] = await Promise.all([
    searchParams,
    getGoalTree(),
    getGoalOptions(),
    getGoalFormOptions(),
    can(session.user.id, "goals.create"),
    can(session.user.id, "goals.edit"),
    // OGS-78: phần "Mục tiêu kinh doanh" của form tạo (chỉ người có "Xem Tổng quan CEO"; dự án chỉ nạp khi có quyền).
    loadBizFormContext(authz),
    getBizLocale(),
  ]);

  return (
    <BizLocaleProvider locale={locale}>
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
        openCreateBusiness={sp.business === "1"}
        biz={biz}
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
    </BizLocaleProvider>
  );
}
