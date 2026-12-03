import { getWorkItemTypes } from "@/actions/spaces";
import { WorkTypesManager } from "@/components/spaces/work-types-manager";

export default async function WorkTypesSettingsPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const workItemTypes = await getWorkItemTypes(spaceId);

  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">Work Types</h1>
        <p className="text-[13px] text-slate-500 mt-1">
          Manage the types of work items available in this space. Each type has an icon, color, and can have specific fields.
        </p>
      </div>

      <WorkTypesManager workItemTypes={workItemTypes} spaceId={spaceId} />
    </div>
  );
}
