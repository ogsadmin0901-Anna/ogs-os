import { ScreenForbidden } from "@/components/screen-state";

// Không mở được một trang CRM (không phải thành viên space CRM, space không phải CRM…) — máy chủ từ chối → trạng thái "Không có quyền"
// dùng chung (OGS-63): không hiện nội dung / tên bản ghi, có nút về Việc của tôi.
export function CrmAccessError({ message, title = "Không mở được trang này" }: { message: string; title?: string }) {
  return <ScreenForbidden title={title} message={message} />;
}
