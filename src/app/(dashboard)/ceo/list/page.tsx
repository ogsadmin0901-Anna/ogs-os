import { redirect } from "next/navigation";
import { CEO_CASH_PATH } from "@/lib/ceo/ceo-overview-model";

// OGS-190: trang danh sách theo 4 thẻ cũ của OGS-36 đã bỏ — đường dẫn cũ /ceo/list chuyển về tab Dòng tiền & Công nợ (OGS-337; trước là
// tab Điều hành) của CEO Command Center (trang /ceo tự kiểm quyền: không phải CEO V6.3 → 403).
export default function CeoListRedirect(): never {
  redirect(CEO_CASH_PATH);
}
