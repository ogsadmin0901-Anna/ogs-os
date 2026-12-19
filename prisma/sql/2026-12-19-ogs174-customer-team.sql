-- Ogs OS — OGS-174 (V6.3 P1 · 09): quyền xem việc / khách theo Không gian + team.
-- Cột "team_id" trên khách (crm_customer) → bảng "teams" V6.3 (OGS-166 — Manager = vai v63_mgr, team = teams.manager_id; Staff =
-- user.team_id). KHÔNG phải phòng ban HR. db push thường đã tạo cột / khoá / index; các lệnh dưới chạy lại an toàn (IF NOT EXISTS /
-- kiểm pg_constraint). Chạy sau file OGS-166 (tên xếp sau) nên bảng "teams" đã có.
-- KHÔNG gán team cho khách cũ (Anna chốt 19/12: Anna tự gắn team cho từng khách ở hồ sơ khách). Khách chưa gắn team: chỉ CEO, Finance,
-- người phụ trách thấy. Không tạo vai trò mới (Manager dùng chung v63_mgr của OGS-166).
-- Phát hành tự chạy file này 1 lần (sau db push). Không BEGIN / COMMIT.

ALTER TABLE "crm_customer" ADD COLUMN IF NOT EXISTS "team_id" VARCHAR(30);

CREATE INDEX IF NOT EXISTS "crm_customer_team_id_idx" ON "crm_customer"("team_id");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_customer_team_id_fkey') THEN
    ALTER TABLE "crm_customer"
      ADD CONSTRAINT "crm_customer_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
