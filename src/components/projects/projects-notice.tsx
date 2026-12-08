import { ScreenForbidden } from "@/components/screen-state";

/**
 * Không mở được tab / trang Dự án (không có quyền, space không có tab này…) — câu báo lấy từ ActionError của server. Trạng thái "Không có
 * quyền" dùng chung (OGS-63): không hiện nội dung / tên dự án, có nút về Việc của tôi.
 */
export function ProjectsNotice({ title, message }: { title: string; message: string }) {
  return (
    <div data-projects-notice>
      <ScreenForbidden title={title} message={message} />
    </div>
  );
}
