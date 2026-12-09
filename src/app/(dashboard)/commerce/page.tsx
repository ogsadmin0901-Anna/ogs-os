import { ComingSoon } from "@/components/os/os-ui";
import { appNavItem } from "@/lib/app-shell/app-nav-model";

// Mục sidebar "Commerce Operations" (OGS-71): chưa có tính năng — khung + banner (layout) + trạng thái "Sắp có".
export default function CommercePage() {
  return <ComingSoon label={appNavItem("commerce").label} />;
}
