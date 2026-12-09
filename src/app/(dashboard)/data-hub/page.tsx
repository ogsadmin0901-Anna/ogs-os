import { ComingSoon } from "@/components/os/os-ui";
import { appNavItem } from "@/lib/app-shell/app-nav-model";

// Mục sidebar "Data Hub" (OGS-71): chưa có tính năng — khung + banner (layout) + trạng thái "Sắp có".
export default function DataHubPage() {
  return <ComingSoon label={appNavItem("data-hub").label} />;
}
