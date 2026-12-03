// Ô "Quay video demo" của việc (owner 2026-11-27): người chọn có cho agent quay video demo việc này (rồi gửi group sản phẩm) hay không.
// Mặc định KHÔNG quay — quay demo tốn nhiều hạn mức Claude. Chỉ người đổi (panel); bot chỉ đọc (GET /tasks/KEY-12 demoVideo). Subtask
// không quay demo (bộ chạy đã bỏ subtask). Luật thuần ở đây (có test: demo-video-model.test.ts).

export type DemoVideoChoice = "off" | "on";

/** Nhãn ô trên panel + lịch sử việc. */
export const DEMO_VIDEO_LABEL = "Quay video demo";
/** Tên trường trong lịch sử việc (task_activity.field). */
export const DEMO_VIDEO_ACTIVITY_FIELD = "demoVideo";

const OFF_LABEL = "Không quay";
const ON_LABEL = "Quay";

/** Lựa chọn trên panel — mặc định đứng đầu. */
export const DEMO_VIDEO_OPTIONS: readonly { value: DemoVideoChoice; label: string }[] = [
  { value: "off", label: OFF_LABEL },
  { value: "on", label: ON_LABEL },
];

/** "on" → true, "off" → false, khác → null (không hợp lệ). THUẦN. */
export function parseDemoVideoChoice(v: unknown): boolean | null {
  if (v === "on") return true;
  if (v === "off") return false;
  return null;
}

export function demoVideoChoiceOf(value: boolean): DemoVideoChoice {
  return value ? "on" : "off";
}

/** Chữ ghi lịch sử việc. THUẦN. */
export function demoVideoActivityValue(value: boolean): string {
  return value ? ON_LABEL : OFF_LABEL;
}
