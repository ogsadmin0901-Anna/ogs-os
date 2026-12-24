import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/require-auth";
import { canAccessSpaceConfig, getSpaceConfigAccess, isSpaceConfigAdmin } from "@/lib/authz";
import { getSpaceMembers, getSpaceSettingsInfo, getWorkItemTypes } from "@/actions/spaces";
import { listHrFinTemplates } from "@/actions/hr-fin";
import { withAgentsLast } from "@/lib/system-users-server";
import { isHrFinSpaceType } from "@/lib/hr-fin/hr-fin-model";
import { HrFinTemplatesManager } from "@/components/hr-fin/hr-fin-templates-manager";

// Cài đặt → "Mẫu việc định kỳ" của space HR & FIN (OGS-148). Thành viên xem; chỉ chủ space + Admin / CEO (OGS-238) thêm / sửa / xoá / bật-tắt.
export default async function RecurringTemplatesPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const session = await requireAuth();
  if (!(await canAccessSpaceConfig(session, spaceId))) notFound();
  const space = await getSpaceSettingsInfo(spaceId);
  if (!space || !isHrFinSpaceType(space.type)) notFound();
  const [templates, access, configAdmin, members, types] = await Promise.all([
    listHrFinTemplates(spaceId),
    getSpaceConfigAccess(session, spaceId),
    isSpaceConfigAdmin(session),
    getSpaceMembers(spaceId).then(withAgentsLast),
    getWorkItemTypes(spaceId),
  ]);
  return (
    <HrFinTemplatesManager
      spaceId={spaceId}
      templates={templates}
      canEdit={access.isOwner || configAdmin}
      people={members.filter((m) => !m.isAgent).map((m) => ({ id: m.id, name: m.name }))}
      workTypes={types.filter((t) => t.name !== "Epic").map((t) => ({ id: t.id, name: t.name }))}
    />
  );
}
