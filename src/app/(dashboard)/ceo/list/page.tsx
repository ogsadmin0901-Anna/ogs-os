import { redirect } from "next/navigation";
import { CEO_OPS_PATH } from "@/lib/ceo/ceo-overview-model";

// OGS-190: trang danh sách theo 4 thẻ cũ của OGS-36 đã bỏ — đường dẫn cũ /ceo/list chuyển về tab Điều hành của CEO Overview (trang /ceo tự
// kiểm quyền: thiếu quyền → 403).
export default function CeoListRedirect(): never {
  redirect(CEO_OPS_PATH);
}
