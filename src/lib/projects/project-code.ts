import "server-only";

// Cấp mã dự án PRJ### (OGS-35 PRJ-01) — thân hàm ở project-code-db.ts (tách để test trên Postgres thật gọi được, OGS-112).
export { nextProjectCode } from "@/lib/projects/project-code-db";
