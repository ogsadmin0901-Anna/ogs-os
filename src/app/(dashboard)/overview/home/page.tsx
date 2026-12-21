import { UnderConstruction } from "@/components/os/under-construction";
import { AttendanceCard } from "@/components/attendance/attendance-card";
import { requireAuth } from "@/lib/require-auth";

// W02 Trang chủ (Commercial Manager / Staff) — trang tạm của menu V6.3 (OGS-166), có thẻ Check IN / OUT (OGS-194). Mọi người đăng nhập đều mở được.
export default async function Page() {
  await requireAuth();
  return (
    <>
      <AttendanceCard />
      <UnderConstruction navKey="home" />
    </>
  );
}
