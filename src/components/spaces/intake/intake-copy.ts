// Câu chữ riêng của tab Discovery (chỉ UI dùng). Nhãn / luật dùng chung client + server: @/lib/intake.
import { ACCEPTED_RECENT_DAYS, type DiscoverySection } from "@/lib/intake";

/** Câu ngắn bên phải đầu danh sách (mỗi mục 1 câu). */
export const DISCOVERY_SECTION_HINT: Record<DiscoverySection, string> = {
  proposed: "Kéo để xếp hạng, mục trên cùng được cân nhắc trước",
  next: "Làm sau các việc đang chạy — kéo để xếp thứ tự",
  later: "Chưa làm trong thời gian tới — xem lại khi có chỗ",
  acceptedRecent: `Đã đưa vào Backlog trong ${ACCEPTED_RECENT_DAYS} ngày qua, theo dõi tiếp ở Backlog`,
  declined: "Giữ lại kèm lý do, mở lại được",
};

/** Người xem không có quyền sửa (không quyết định / xếp hạng được). */
export const DISCOVERY_READ_ONLY_HINT = "Bạn chỉ xem được — cần quyền “Quyết định ở Discovery” trong space để quyết định";

/** Trạng thái trống của từng mục: 1 câu nói chuyện gì + 1 câu gợi ý việc tiếp theo. */
export const DISCOVERY_EMPTY_TEXT: Record<DiscoverySection, { title: string; hint: string }> = {
  proposed: {
    title: "Chưa có đề xuất nào",
    hint: "Bấm “Đề xuất” ở đầu danh sách, chỉ cần tên US và mô tả. Đề xuất chưa vào Backlog cho tới khi được chọn Làm ngay.",
  },
  next: {
    title: "Chưa có mục nào ở Tiếp theo",
    hint: "Chọn “Tiếp theo” cho đề xuất sẽ làm ngay sau các việc đang chạy — cả nhóm biết việc gì đến lượt.",
  },
  later: {
    title: "Chưa có mục nào Để sau",
    hint: "Mục Để sau vẫn nằm ở Discovery, không vào Backlog — chuyển sang Tiếp theo hoặc Làm ngay khi có chỗ.",
  },
  acceptedRecent: {
    title: `Chưa có US nào vào Backlog trong ${ACCEPTED_RECENT_DAYS} ngày qua`,
    hint: "US được chọn Làm ngay sẽ xuống cuối Backlog và hiện ở đây kèm sprint đang chứa nó.",
  },
  declined: {
    title: "Chưa có mục nào bị Không làm",
    hint: "Mục Không làm được giữ lại kèm lý do và mở lại được bất cứ lúc nào.",
  },
};

/** Trạng thái trống khi bộ lọc ẩn hết các dòng của mục. */
export const DISCOVERY_FILTERED_EMPTY = {
  title: "Không có mục nào khớp bộ lọc",
  hint: "Thử bỏ bớt điều kiện lọc hoặc đổi từ khoá.",
};
