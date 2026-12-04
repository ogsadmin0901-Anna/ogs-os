import { unstable_rethrow } from "next/navigation";
import { listCampaigns } from "@/actions/crm-campaign";
import { getSpaceMembers } from "@/actions/spaces";
import { withoutSystemUsers } from "@/lib/system-users-server";
import { CampaignList } from "@/components/crm/campaign/campaign-list";
import { CrmAccessError } from "@/components/crm/crm-access-error";
import { actionErrorMessage } from "@/lib/action-error";
import { getSpaceAccess } from "@/lib/authz";
import { requireAuth } from "@/lib/require-auth";

// Chiến dịch tiếp thị (QMSDEV-20, docs/specs/CRM-campaign.md) — danh sách + tạo mới.
export default async function CampaignsPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const session = await requireAuth();
  let campaigns: Awaited<ReturnType<typeof listCampaigns>>;
  try {
    campaigns = await listCampaigns(spaceId);
  } catch (err) {
    unstable_rethrow(err);
    return <CrmAccessError message={actionErrorMessage(err)} />;
  }
  const [members, access] = await Promise.all([getSpaceMembers(spaceId).then(withoutSystemUsers), getSpaceAccess(session, spaceId).catch(() => null)]);
  return (
    <CampaignList
      spaceId={spaceId}
      campaigns={campaigns}
      members={members.map((m) => ({ id: m.id, name: m.name, avatarUrl: m.avatarUrl }))}
      meId={session.user.id}
      canCreate={access?.permissions.includes("customer.create") ?? false}
    />
  );
}
