-- Ogs OS — OGS-316: Deadline gốc của việc (cột "original_due_date") cho % đúng hạn của Workload theo PIC.
-- 1) Cột mới (DATE, cho phép trống) + index — đúng model WorkItem.originalDueDate ở prisma/schema.prisma (`prisma db push` cũng tạo; ở đây
--    IF NOT EXISTS, đúng tên Prisma đặt — chạy trước hay sau db push đều không lệch).
-- 2) Điền bù việc cũ (SỬA DÒNG CŨ — Anna duyệt bản xem trước trước khi gộp: `npm run data:v63 -- preview --only OGS-316`, mục
--    src/lib/import/data-fix-ogs316.ts dựng đúng 2 câu UPDATE dưới):
--    a) Hạn đầu tiên khác rỗng trong lịch sử sửa Hạn (task_activity field 'deadline': giá trị cũ của lần sửa đầu, rồi giá trị mới của từng
--       lần sửa theo thời gian). Giá trị không phải ngày hợp lệ "YYYY-MM-DD" thì bỏ qua (không làm hỏng lần phát hành).
--    b) Không có lịch sử → Hạn hiện tại. Không có Hạn → để trống.
--    Chỉ đụng việc có original_due_date đang trống → chạy lại không đổi gì.
-- 3) Trigger: việc được đặt Hạn khác rỗng lần đầu (lúc tạo hoặc sửa sau) → ghi Hạn đó vào original_due_date; đã có giá trị thì không tự
--    đổi nữa (sửa Hạn, tự dời Ngày làm OGS-312 không đụng). Một chỗ cho mọi đường ghi (form, Quick Add, API agent, MCP, việc lặp, nhập file).
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn. Không BEGIN / COMMIT.

ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "original_due_date" DATE;
CREATE INDEX IF NOT EXISTS "work_item_original_due_date_idx" ON "work_item"("original_due_date");

-- 2a) Hạn đầu tiên khác rỗng trong lịch sử sửa Hạn.
UPDATE "work_item" w
   SET "original_due_date" = h."first_due"
  FROM (
    SELECT DISTINCT ON (s."wid") s."wid" AS "work_item_id", s."d" AS "first_due"
      FROM (
        SELECT q."wid", q."at", q."aid", q."pos", q."v",
               CASE WHEN q."v" ~ '^[12][0-9]{3}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])'
                    THEN (left(q."v", 7) || '-01')::date + (substr(q."v", 9, 2)::int - 1) END AS "d"
          FROM (
            SELECT a."workItemId" AS "wid", a."createdAt" AS "at", a."id" AS "aid", 0 AS "pos", a."oldValue" AS "v"
              FROM "task_activity" a WHERE a."field" = 'deadline'
            UNION ALL
            SELECT a."workItemId", a."createdAt", a."id", 1, a."newValue"
              FROM "task_activity" a WHERE a."field" = 'deadline'
          ) q
      ) s
     WHERE s."d" IS NOT NULL AND to_char(s."d", 'YYYY-MM-DD') = left(s."v", 10)
     ORDER BY s."wid", s."at", s."aid", s."pos"
  ) h
 WHERE w."id" = h."work_item_id" AND w."original_due_date" IS NULL;

-- 2b) Không có lịch sử sửa Hạn → Hạn hiện tại.
UPDATE "work_item" SET "original_due_date" = "deadline" WHERE "original_due_date" IS NULL AND "deadline" IS NOT NULL;

-- 3) Ghi Deadline gốc khi việc có Hạn khác rỗng lần đầu.
CREATE OR REPLACE FUNCTION ogs_work_item_original_due_date() RETURNS trigger AS $$
BEGIN
  IF NEW."original_due_date" IS NULL AND NEW."deadline" IS NOT NULL THEN
    NEW."original_due_date" := NEW."deadline";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS work_item_original_due_date ON "work_item";
CREATE TRIGGER work_item_original_due_date BEFORE INSERT OR UPDATE OF "deadline" ON "work_item"
  FOR EACH ROW EXECUTE FUNCTION ogs_work_item_original_due_date();
