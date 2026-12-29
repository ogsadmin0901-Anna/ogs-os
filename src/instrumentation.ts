// Chạy 1 lần khi máy chủ Next khởi động (Next.js instrumentation hook — chỉ phía Node.js, không chạy ở Edge).
// OGS-372: bật vòng đồng bộ Meeting ↔ Google Calendar mỗi 10 phút (src/lib/google/meeting-gsync.ts). Import động → gói Edge / build không
// kéo theo Prisma, Redis.

export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startMeetingSyncLoop } = await import("@/lib/google/meeting-gsync");
  startMeetingSyncLoop();
}
