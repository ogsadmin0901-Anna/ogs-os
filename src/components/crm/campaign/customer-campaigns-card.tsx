import Link from "next/link";
import { Icon } from "@/components/sales/customer/customer-icons";
import { CollapsibleCard } from "@/components/sales/customer/customer-ui";
import { ContactStatusBadge } from "@/components/crm/campaign/campaign-ui";
import { useTranslations } from "next-intl";

// Thẻ khách hàng → khối "Chiến dịch": khách đang / đã nằm trong chiến dịch nào, kết quả, người thực hiện.

export interface CustomerCampaignItem {
  id: string;
  status: string;
  note: string | null;
  assignee: { id: string; name: string } | null;
  reason: { name: string } | null;
  campaign: { id: string; code: string; name: string; status: string };
}

export function CustomerCampaignsCard({ spaceId, items }: { spaceId: string; items: CustomerCampaignItem[] }) {
  const t = useTranslations("components.crm.campaign.customerCampaignsCard");
  if (items.length === 0) return null;
  return (
    <CollapsibleCard id="campaigns" title={t("chienDich")} icon={<Icon name="activity" size={14} />} meta={items.length} mobileCollapsed bodyClassName="px-4 pb-3 pt-0">
      <ul className="space-y-2.5">
        {items.map((it) => (
          <li key={it.id} className="text-[12px]">
            <Link href={`/spaces/${spaceId}/campaigns/${it.campaign.id}`} className="font-semibold text-blue-700 hover:underline">
              {it.campaign.code} {it.campaign.name}
            </Link>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
              <ContactStatusBadge status={it.status} />
              {it.reason && <span className="text-red-700">{it.reason.name}</span>}
              <span className="text-slate-500">· {it.assignee?.name ?? t("chuaGan")}</span>
            </div>
          </li>
        ))}
      </ul>
    </CollapsibleCard>
  );
}
