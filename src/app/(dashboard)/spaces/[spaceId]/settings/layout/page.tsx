import { getWorkItemTypes } from "@/actions/spaces";
import { FieldLayoutPage } from "@/components/spaces/field-layout-page";

export default async function LayoutSettingsPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const workItemTypes = await getWorkItemTypes(spaceId);

  return (
    <div className="max-w-5xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">Work Item Layout</h1>
        <p className="text-[13px] text-slate-500 mt-1">
          Configure the visibility and order of fields for each work type. Select a work type to customize its layout.
        </p>
      </div>

      <FieldLayoutPage workItemTypes={workItemTypes} spaceId={spaceId} />
    </div>
  );
}
