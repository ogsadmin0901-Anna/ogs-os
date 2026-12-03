import { auth } from "@/lib/auth";
import { getBugStories } from "@/actions/work-items";
import { getUsers, getProducts } from "@/actions/lookups";
import { getWorkItemTypes, getSpace } from "@/actions/spaces";
import { BugWorkItemsView } from "@/components/bugs/bug-work-items-view";
import { isBugWorkItemTypeName } from "@/lib/bug-rules";

export default async function SpaceBugsPage({
  params,
}: {
  params: Promise<{ spaceId: string }>;
}) {
  const { spaceId } = await params;
  const [session, bugs, users, products, workItemTypes, space] = await Promise.all([
    auth(),
    getBugStories(spaceId),
    getUsers(),
    getProducts(),
    getWorkItemTypes(spaceId),
    getSpace(spaceId),
  ]);
  const userRole = session?.user?.role ?? "DEV";
  const bugType = workItemTypes.find((t) => isBugWorkItemTypeName(t.name));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-[14px] text-slate-500">Track and manage bugs in this space</p>
      </div>
      <BugWorkItemsView bugs={bugs} userRole={userRole} users={users} products={products} spaceId={spaceId} spaceKey={space?.key ?? ""} bugTypeId={bugType?.id} />
    </div>
  );
}
