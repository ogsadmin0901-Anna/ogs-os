import { UnderConstruction } from "@/components/os/under-construction";
import { requireAuth } from "@/lib/require-auth";

// W02 Trang chủ (Commercial Manager / Staff) — trang tạm của menu V6.3 (OGS-166). Mọi người đăng nhập đều mở được.
export default async function Page() {
  await requireAuth();
  return <UnderConstruction navKey="home" />;
}
