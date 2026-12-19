import { UnderConstruction } from "@/components/os/under-construction";
import { requireAuth } from "@/lib/require-auth";

// Chấm công & OT — trang tạm của menu V6.3 (OGS-166), mục chung của mọi vai trò.
export default async function Page() {
  await requireAuth();
  return <UnderConstruction navKey="attendance" />;
}
