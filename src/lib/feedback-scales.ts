// Mô tả mặc định thang điểm Reach / Impact / Effort của bảng Feedback (Field settings — space ghi đè được, lưu ở
// feedback_field_setting). THUẦN, không import gì: bảng (components/feedback/feedback-view.ts COLUMNS) và API agent (gửi thang điểm
// cho Agent PO chấm — lib/agent/feedback.ts) dùng chung 1 nguồn.

export type FeedbackScaleKey = "reach" | "impact" | "effort";

export const FEEDBACK_SCALE_KEYS: readonly FeedbackScaleKey[] = ["reach", "impact", "effort"];

export const FEEDBACK_SCALE_DEFAULTS: Record<FeedbackScaleKey, string> = {
  reach: "Số lượng người dùng sử dụng:\n• 0: Chưa release\n• 1: Release các clubs Arena\n• 2: Ít người dùng\n• 3: Trung bình\n• 4: Tốt\n• 5: Rất nhiều",
  impact: "Chấm tay — mức đóng góp của feedback vào mục tiêu / Theme:\n• 1: Rất thấp\n• 2: Thấp\n• 3: Trung bình\n• 4: Cao\n• 5: Rất cao",
  effort: "Công sức để làm (càng cao càng tốn):\n• 1: Vài giờ\n• 2: 1–2 ngày\n• 3: Khoảng 1 tuần\n• 4: 2–3 tuần\n• 5: Hơn 1 tháng",
};
