import { forbidden } from "next/navigation";
import { PeopleHomeBody } from "@/components/people-home/people-home-body";
import { requireAuth } from "@/lib/require-auth";
import { canOpenPeopleHomeFor } from "@/lib/hr/people-home";

// W35 Trang chủ People (OGS-198) — thay trang tạm. Chỉ vai V6.3 CEO / People + Admin; vai khác (kể cả CEO / HR cũ), bot → màn Không có
// quyền (forbidden()), kiểm ở máy chủ TRƯỚC khi đọc gì; API cùng luật: GET /api/v1/people-home. Nội dung: PeopleHomeBody (dùng chung
// với tab Tổng quan của khung People /hr/overview — OGS-416). Đang tải cả trang: loading.tsx · lỗi cả trang: error.tsx. OGS-417: bộ lọc
// ?month=&department=&status=; khối Chi phí nhân sự chỉ người có quyền lương (khối tự kiểm ở máy chủ).
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const session = await requireAuth();
  if (!(await canOpenPeopleHomeFor(session))) forbidden();
  return <PeopleHomeBody session={session} searchParams={await searchParams} />;
}
