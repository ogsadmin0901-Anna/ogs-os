import { ComingSoon } from "@/components/os/os-ui";
import { appNavItem } from "@/lib/app-shell/app-nav-model";

// Mục sidebar "Báo cáo & Tài chính" (OGS-71): chưa có tính năng — khung + banner (layout) + trạng thái "Sắp có".
export default function FinancePage() {
  return <ComingSoon label={appNavItem("finance").label} />;
}
