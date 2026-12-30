// Phần chỉ chạy ở Node.js của instrumentation (src/instrumentation.ts import động file này trong khối NEXT_RUNTIME === "nodejs").
// Được phép kéo Prisma, Redis (ioredis) — không bao giờ vào gói Edge.
import { startMeetingSyncLoop } from "@/lib/google/meeting-gsync";

startMeetingSyncLoop();
