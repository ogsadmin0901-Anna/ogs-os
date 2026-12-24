-- Ogs OS — OGS-235 (gỡ ngay cho Sang): THÊM tài khoản Nhật Sang (sang.nhat) vào space Finance (mã FIN, loại HR & FIN) với vai "Thành viên".
-- CHẠY TAY sau khi Anna duyệt — phát hành KHÔNG tự chạy file trong prisma/sql/manual/. Quay lui: …-1-them-sang-vao-fin-rollback.sql.
-- (Cách khác, không cần file này: Anna mở space FIN → Cài đặt → Thành viên → Thêm Nhật Sang.)
--
-- Lưu ý: là thành viên space FIN thì Sang (vai Tài chính & Nhân sự) THẤY MỌI VIỆC của space FIN (cả việc Finance lẫn việc People của
-- space này) — đúng luật thành viên hiện nay. Sau khi gộp code OGS-235, Sang tạo được việc Finance mà KHÔNG cần file này (chỉ thấy việc
-- mình tạo) — file này chỉ để gỡ cho Sang trong lúc chờ phát hành.
--
-- Làm đúng như addSpaceMember (src/actions/spaces.ts) với vai Thành viên: 1 dòng space_member (role MEMBER, vai trò "member" của space —
-- space chưa có dòng vai trò thì để trống = Thành viên mặc định) + 1 dòng audit_log để file quay lui chỉ gỡ đúng dòng này thêm.
-- Kiểm trước khi ghi (sai → dừng, không ghi gì): có tài khoản, không phải bot; có space mã FIN loại HR & FIN. Đã là thành viên → chỉ báo.
-- Danh sách thành viên được cache tối đa 2 phút — sau 2 phút Sang thấy space FIN trong ô chọn Tạo việc.
--
-- Cách chạy:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-24-ogs235-1-them-sang-vao-fin.sql      (hiện dòng NOTICE)
--   hoặc: npx prisma db execute --file prisma/sql/manual/2026-12-24-ogs235-1-them-sang-vao-fin.sql --schema prisma/schema.prisma

BEGIN;

DO $$
DECLARE
  v_username  TEXT := 'sang.nhat';
  v_space_key TEXT := 'FIN';
  v_user      RECORD;
  v_space     RECORD;
  v_role_id   VARCHAR(30);
  v_member_id VARCHAR(30);
BEGIN
  SELECT "id", "role"::text AS account_role INTO v_user FROM "user" WHERE "username" = v_username;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OGS-235: không thấy tài khoản có tên đăng nhập "%" — dừng, không ghi gì', v_username;
  END IF;
  IF v_user.account_role = 'SYSTEM' THEN
    RAISE EXCEPTION 'OGS-235: "%" là tài khoản hệ thống (bot) — không thêm vào space HR & FIN', v_username;
  END IF;

  SELECT "id", "name", "type"::text AS space_type INTO v_space FROM "space" WHERE "key" = v_space_key;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OGS-235: không thấy space mã "%" — xem mục F của file tra cứu (…-0-tra-cuu.sql) rồi sửa v_space_key', v_space_key;
  END IF;
  IF v_space.space_type <> 'HR_FIN' THEN
    RAISE EXCEPTION 'OGS-235: space "%" không phải loại HR & FIN (đang: %) — dừng', v_space_key, v_space.space_type;
  END IF;

  IF EXISTS (SELECT 1 FROM "space_member" WHERE "spaceId" = v_space.id AND "userId" = v_user.id) THEN
    RAISE NOTICE 'OGS-235: "%" đã là thành viên space % — không đổi gì', v_username, v_space_key;
    RETURN;
  END IF;

  SELECT "id" INTO v_role_id FROM "space_role" WHERE "spaceId" = v_space.id AND "key" = 'member';
  v_member_id := 'sql' || substr(md5(random()::text || clock_timestamp()::text), 1, 26);
  INSERT INTO "space_member" ("id", "role", "createdAt", "spaceId", "userId", "spaceRoleId")
  VALUES (v_member_id, 'MEMBER', now(), v_space.id, v_user.id, v_role_id);

  INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after", "created_at")
  VALUES ('sql' || substr(md5(random()::text || clock_timestamp()::text), 1, 26), NULL, 'space.member.add', 'space', v_space.id,
          NULL, jsonb_build_object('userId', v_user.id, 'memberId', v_member_id, 'role', 'MEMBER', 'source', 'OGS-235'), now());

  RAISE NOTICE 'OGS-235: đã thêm "%" vào space % (%) vai Thành viên + 1 dòng audit_log', v_username, v_space_key, v_space.name;
END $$;

COMMIT;
