import { getSpace } from "@/actions/spaces";
import { JqlSearch } from "@/components/spaces/jql-search";

export default async function SearchPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const space = await getSpace(spaceId);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">Advanced Search</h1>
        <p className="text-[13px] text-slate-500 mt-1">Query work items with JQL-lite syntax</p>
      </div>
      <JqlSearch spaceId={spaceId} spaceKey={space?.key ?? "TASK"} />
    </div>
  );
}
