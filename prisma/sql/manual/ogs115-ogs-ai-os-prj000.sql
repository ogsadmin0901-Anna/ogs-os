-- Ogs OS — OGS-115: DỰ PHÒNG — đổi dự án nội bộ "OGS AI OS" từ PRJ001 sang PRJ000 (nhường PRJ001 cho Couple TX / CUS001).
--
-- CÁCH CHÍNH: sau khi lên bản, Admin hệ thống mở trang dự án "OGS AI OS" → nút "Đổi mã" → PRJ000. Chỉ dùng file này khi không dùng được nút.
-- File nằm trong prisma/sql/manual/ nên phát hành KHÔNG tự chạy (phát hành chỉ chạy prisma/sql/20*.sql).
--
-- Thứ tự triển khai: (1) bảng nhật ký (2026-12-10-ogs115-project-code-log.sql — phát hành tự chạy) → (2) lên bản →
-- (3) đổi PRJ001 → PRJ000 (nút, hoặc file này) → (4) mới nhập 21 dự án khách PRJ001–PRJ021.
--
-- Chạy tay (staging trước, rồi production) — SỬA tên đăng nhập Admin ở dòng v_admin trước khi chạy:
--   npx prisma db execute --file prisma/sql/manual/ogs115-ogs-ai-os-prj000.sql --schema prisma/schema.prisma
--
-- Kiểm trước khi ghi (sai 1 điều → dừng, không ghi gì): đúng 1 dự án tên "OGS AI OS" đang giữ PRJ001; PRJ000 chưa có dự án nào
-- trong space đó; tài khoản v_admin là Admin hệ thống. Chạy lại khi đã đổi xong → chỉ báo, không ghi gì.
-- Ghi: mã mới + 1 dòng nhật ký (space_project_code_log). Bộ đếm PRJ chỉ tăng (GREATEST) — đổi xuống PRJ000 nên bộ đếm giữ nguyên.
-- Việc / nhóm việc / mục tiêu / lịch / chat nối dự án theo id → không đổi gì ở các bảng đó.

DO $$
DECLARE
  v_admin    TEXT := 'SUA_TEN_DANG_NHAP_ADMIN';
  v_admin_id VARCHAR(30);
  v_project  RECORD;
  v_count    INT;
BEGIN
  SELECT "id" INTO v_admin_id FROM "user" WHERE "username" = v_admin AND "role" = 'ADMIN';
  IF v_admin_id IS NULL THEN
    RAISE EXCEPTION 'OGS-115: không thấy Admin hệ thống có tên đăng nhập "%" — sửa dòng v_admin', v_admin;
  END IF;

  -- Đã đổi xong (chạy lại) → không làm gì.
  IF EXISTS (SELECT 1 FROM "space_project" WHERE "name" = 'OGS AI OS' AND "projectCode" = 'PRJ000')
     AND NOT EXISTS (SELECT 1 FROM "space_project" WHERE "name" = 'OGS AI OS' AND "projectCode" = 'PRJ001') THEN
    RAISE NOTICE 'OGS-115: "OGS AI OS" đã là PRJ000 — không làm gì';
    RETURN;
  END IF;

  SELECT COUNT(*) INTO v_count FROM "space_project" WHERE "name" = 'OGS AI OS' AND "projectCode" = 'PRJ001';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'OGS-115: cần đúng 1 dự án "OGS AI OS" mã PRJ001, đang thấy % — dừng, không ghi gì', v_count;
  END IF;
  SELECT "id", "spaceId" INTO v_project FROM "space_project" WHERE "name" = 'OGS AI OS' AND "projectCode" = 'PRJ001';

  IF EXISTS (SELECT 1 FROM "space_project" WHERE "spaceId" = v_project."spaceId" AND upper("projectCode") = 'PRJ000') THEN
    RAISE EXCEPTION 'OGS-115: PRJ000 đã có dự án khác trong space này — dừng, không ghi gì';
  END IF;

  UPDATE "space_project" SET "projectCode" = 'PRJ000', "updatedAt" = now() WHERE "id" = v_project."id";

  INSERT INTO "crm_code_counter" ("spaceId", "key", "value", "updatedAt")
  VALUES (
    v_project."spaceId", 'PRJ',
    COALESCE((SELECT MAX(CAST(substr("projectCode", 4) AS BIGINT))::int FROM "space_project"
              WHERE "spaceId" = v_project."spaceId" AND "projectCode" ~ '^PRJ[0-9]+$'), 0),
    now()
  )
  ON CONFLICT ("spaceId", "key") DO UPDATE SET "value" = GREATEST("crm_code_counter"."value", EXCLUDED."value"), "updatedAt" = now();

  INSERT INTO "space_project_code_log" ("id", "projectId", "oldCode", "newCode", "changedById", "createdAt")
  VALUES ('sql' || substr(md5(random()::text || clock_timestamp()::text), 1, 26), v_project."id", 'PRJ001', 'PRJ000', v_admin_id, now());

  RAISE NOTICE 'OGS-115: đã đổi "OGS AI OS" PRJ001 → PRJ000 (dự án %)', v_project."id";
END $$;
