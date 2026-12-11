import { SpaceUnavailableNotice } from "@/components/spaces/space-unavailable";

// Trang trong 1 space gọi notFound() (bản ghi không còn / không thuộc space trên link) → cùng câu báo chung của OGS-149, kèm nút
// Về Việc của tôi — không phải trang 404 trống.
export default function SpaceNotFound() {
  return <SpaceUnavailableNotice />;
}
