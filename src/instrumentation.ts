// Chạy 1 lần khi máy chủ Next khởi động (Next.js instrumentation hook).
// OGS-372: bật vòng đồng bộ Meeting ↔ Google Calendar mỗi 10 phút (src/lib/google/meeting-gsync.ts).
// Next build file này cho CẢ Node lẫn Edge. Phải để import nằm TRONG khối `if (process.env.NEXT_RUNTIME === "nodejs")` (đúng mẫu tài liệu
// Next) — webpack thay NEXT_RUNTIME bằng hằng số rồi bỏ cả khối ở gói Edge. Viết kiểu `if (!== "nodejs") return;` rồi import phía sau thì
// webpack KHÔNG bỏ được → gói Edge kéo ioredis ("Can't resolve 'stream'") và mọi trang trả 500.

export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    try {
      await import("./instrumentation-node");
    } catch (err) {
      // Vòng đồng bộ Google là phụ — lỗi khi bật (thiếu cấu hình DB, …) không được làm hỏng khởi động app.
      console.error("[gcal-meeting] không bật được vòng đồng bộ Meeting ↔ Google", err);
    }
  }
}
