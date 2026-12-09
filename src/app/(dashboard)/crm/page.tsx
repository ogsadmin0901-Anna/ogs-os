import { SpaceEntry } from "@/components/os/space-entry";

// 01 Khách hàng & CRM (OGS-71): người không thuộc space CRM nào → "Chưa có space"; có space → chọn space.
export default function CrmEntryPage() {
  return <SpaceEntry navKey="crm" />;
}
