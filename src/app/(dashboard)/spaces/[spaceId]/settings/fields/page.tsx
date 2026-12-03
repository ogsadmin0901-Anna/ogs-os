import { getCustomFields } from "@/actions/custom-fields";
import { getWorkItemTypes } from "@/actions/spaces";
import { CustomFieldsManager } from "@/components/spaces/custom-fields-manager";

export default async function FieldsSettingsPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const [fields, workItemTypes] = await Promise.all([
    getCustomFields(spaceId),
    getWorkItemTypes(spaceId),
  ]);

  return (
    <div className="max-w-5xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">Fields</h1>
        <p className="text-[13px] text-slate-500 mt-1">
          Manage system and custom fields for work items in this space. System fields are locked and cannot be modified.
        </p>
      </div>

      <CustomFieldsManager
        fields={fields}
        workItemTypes={workItemTypes}
        spaceId={spaceId}
      />
    </div>
  );
}
