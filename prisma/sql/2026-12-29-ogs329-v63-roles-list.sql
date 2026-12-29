-- Ogs OS — OGS-329: một tài khoản giữ nhiều vai V6.3 (Anna chốt 29/12). Cột user.v63_roles = mọi vai đang giữ; user.v63_role giữ làm vai
-- chính (phần tử đầu) để code cũ vẫn chạy. Quyền = hợp quyền mọi vai (role v63_* tương ứng được gán ở user_role_assignment).
-- `prisma db push` tạo cột từ prisma/schema.prisma (User.v63Roles); ở đây IF NOT EXISTS, đúng dạng Prisma đặt — chạy trước hay sau db push
-- đều không lệch.
-- Sửa dòng cũ: điền v63_roles = [v63_role] cho tài khoản đang có vai mà danh sách còn trống (người dùng cũ không có vai → giữ []).
-- Chạy lại an toàn: chỉ điền dòng danh sách còn trống, không sinh trùng. Không BEGIN / COMMIT.
-- Quay lui (tay, nếu cần): ALTER TABLE "user" DROP CONSTRAINT IF EXISTS "user_v63_roles_chk"; ALTER TABLE "user" DROP COLUMN IF EXISTS
-- "v63_roles"; — và bỏ trường v63Roles trong prisma/schema.prisma. Cột v63_role không bị đụng nên quyền 1 vai giữ nguyên.

ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "v63_roles" VARCHAR(10)[] DEFAULT ARRAY[]::VARCHAR(10)[];

UPDATE "user"
   SET "v63_roles" = ARRAY["v63_role"]::VARCHAR(10)[]
 WHERE "v63_role" IS NOT NULL
   AND cardinality(COALESCE("v63_roles", ARRAY[]::VARCHAR(10)[])) = 0;

-- Mã hợp lệ như luật cột v63_role (5 vai đơn + vai gộp finppl + mã đã bỏ salesops còn ở dữ liệu cũ); bot (enum SYSTEM) không có vai.
ALTER TABLE "user" DROP CONSTRAINT IF EXISTS "user_v63_roles_chk";
ALTER TABLE "user" ADD CONSTRAINT "user_v63_roles_chk"
  CHECK (
    "v63_roles" IS NULL
    OR cardinality("v63_roles") = 0
    OR ("role"::text <> 'SYSTEM' AND "v63_roles" <@ ARRAY['ceo', 'mgr', 'staff', 'fin', 'ppl', 'finppl', 'salesops']::VARCHAR(10)[])
  );
