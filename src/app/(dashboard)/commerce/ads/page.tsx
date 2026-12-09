import { redirect } from "next/navigation";

// /commerce/ads (cấp "Media Ads" trên breadcrumb của trang chi tiết chiến dịch) → tab Media Ads (OGS-81).
export default function CommerceAdsIndex() {
  redirect("/commerce?tab=ads");
}
