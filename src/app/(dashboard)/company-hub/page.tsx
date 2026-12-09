import { ComingSoon } from "@/components/os/os-ui";
import { appNavItem } from "@/lib/app-shell/app-nav-model";

// Mục sidebar "Company Hub" (OGS-71): chưa có tính năng — khung + banner (layout) + trạng thái "Sắp có".
export default function CompanyHubPage() {
  return <ComingSoon label={appNavItem("company-hub").label} />;
}
