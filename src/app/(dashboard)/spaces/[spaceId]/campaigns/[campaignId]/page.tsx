import { notFound, unstable_rethrow } from "next/navigation";
import { getPipelineStages } from "@/actions/crm";
import { getCampaign, listCampaignReasons } from "@/actions/crm-campaign";
import { getLeadOptions } from "@/actions/crm-leads";
import { getSpaceMembers, getWorkItemTypes } from "@/actions/spaces";
import { withoutSystemUsers } from "@/lib/system-users-server";
import { CampaignDetailView } from "@/components/crm/campaign/campaign-detail";
import { CrmAccessError } from "@/components/crm/crm-access-error";
import { actionErrorMessage } from "@/lib/action-error";

// Chi tiết chiến dịch (QMSDEV-20, docs/specs/CRM-campaign.md).
export default async function CampaignDetailPage({ params }: { params: Promise<{ spaceId: string; campaignId: string }> }) {
  const { spaceId, campaignId } = await params;
  let campaign: Awaited<ReturnType<typeof getCampaign>>;
  try {
    campaign = await getCampaign(spaceId, campaignId);
  } catch (err) {
    unstable_rethrow(err);
    return <CrmAccessError message={actionErrorMessage(err)} />;
  }
  if (!campaign) notFound();
  const [members, leadOptions, reasons, types, stages] = await Promise.all([
    getSpaceMembers(spaceId).then(withoutSystemUsers),
    getLeadOptions(spaceId),
    listCampaignReasons(spaceId),
    getWorkItemTypes(spaceId),
    getPipelineStages(spaceId),
  ]);
  const memberList = members.map((m) => ({ id: m.id, name: m.name, avatarUrl: m.avatarUrl }));
  return (
    <CampaignDetailView
      spaceId={spaceId}
      campaign={campaign}
      members={memberList}
      sources={leadOptions.sources}
      products={leadOptions.products}
      reasons={reasons.map((r) => ({ id: r.id, name: r.name, active: r.active }))}
      dealCtx={{
        spaceId,
        dealTypeId: types.find((t) => t.name.toLowerCase() === "deal")?.id ?? null,
        stages: stages.map((s) => ({ id: s.id, name: s.name })),
        members: memberList,
        meId: campaign.meId,
      }}
    />
  );
}
