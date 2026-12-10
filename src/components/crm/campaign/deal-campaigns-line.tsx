"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getDealCampaigns } from "@/actions/crm-campaign";
import { useTranslations } from "next-intl";

// Trang deal: "Từ chiến dịch: CD0001 …" khi deal được tạo / gắn từ chiến dịch (QMSDEV-20). Không có thì không hiện.

export function DealCampaignsLine({ dealId, spaceId }: { dealId: string; spaceId: string }) {
  const t = useTranslations("components.crm.campaign.dealCampaignsLine");
  const [items, setItems] = useState<{ id: string; campaign: { id: string; code: string; name: string } }[]>([]);
  useEffect(() => {
    let alive = true;
    getDealCampaigns(dealId)
      .then((r) => alive && setItems(r))
      .catch(() => alive && setItems([]));
    return () => {
      alive = false;
    };
  }, [dealId]);
  if (items.length === 0) return null;
  return (
    <p className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-[12px] text-slate-600">
      {t("tuChienDich")}
      {items.map((it, i) => (
        <span key={it.id}>
          {i > 0 && ", "}
          <Link href={`/spaces/${spaceId}/campaigns/${it.campaign.id}`} className="font-semibold text-blue-700 hover:underline">
            {it.campaign.code} {it.campaign.name}
          </Link>
        </span>
      ))}
    </p>
  );
}
