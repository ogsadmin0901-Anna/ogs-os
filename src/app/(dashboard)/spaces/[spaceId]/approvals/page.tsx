import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/require-auth";
import { canAccessSpace } from "@/lib/authz";
import { getSpace } from "@/actions/spaces";
import { isHrFinSpaceType } from "@/lib/hr-fin/hr-fin-model";
import { loadHrFinApprovals } from "@/lib/hr-fin/hr-fin-approvals";
import { HrFinApprovalsView } from "@/components/hr-fin/hr-fin-approvals-view";

// Tab "Phê duyệt" của space HR & FIN (OGS-148): việc đang Chờ duyệt. Nút Duyệt chỉ hiện với người được duyệt (cùng luật máy chủ).
export default async function SpaceApprovalsPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const session = await requireAuth();
  if (!(await canAccessSpace(session, spaceId))) notFound();
  const space = await getSpace(spaceId);
  if (!space || !isHrFinSpaceType(space.type)) notFound();
  const rows = await loadHrFinApprovals(session, spaceId);
  return <HrFinApprovalsView rows={rows} spaceId={spaceId} spaceKey={space.key} />;
}
