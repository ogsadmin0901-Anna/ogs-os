-- Ogs OS — tạo sẵn 4 quy trình agent mẫu (cần có user admin). Chạy lại vẫn an toàn.
-- Nguồn: arena-qms 2026-11-18e-named-workflows.sql.
-- ── 3. 4 quy trình agent mẫu ─────────────────────────────────────────────────
DO $$
DECLARE
  uid VARCHAR(30);
  has_legacy BOOLEAN;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "agent_workflow" WHERE "name" IS NOT NULL) THEN
    SELECT "id" INTO uid FROM "user" ORDER BY ("username" = 'admin') DESC, "createdAt" ASC LIMIT 1;
    has_legacy := EXISTS (SELECT 1 FROM "agent_workflow" WHERE "name" IS NULL AND "workType" IS NOT NULL);
    IF uid IS NOT NULL THEN
      INSERT INTO "agent_workflow" ("id", "workType", "name", "whenToUse", "defaultFor", "archived", "steps", "updatedById", "updatedAt")
      SELECT substr(md5(random()::text || t.name), 1, 24), NULL, t.name, t.when_to_use,
             CASE WHEN has_legacy THEN ARRAY[]::VARCHAR(20)[] ELSE t.default_for END, false, t.steps::jsonb, uid, now()
      FROM (VALUES
        ('Tính năng lớn',
         'Dùng khi làm tính năng mới hoặc thay đổi lớn: cần viết yêu cầu rõ và đi đủ các bước soát code, kiểm giao diện, kiểm thử, người duyệt.',
         ARRAY['Story', 'Subtask', '*']::VARCHAR(20)[],
         '{"spec":{"enabled":true,"instructions":""},"code":{"enabled":true,"instructions":""},"review":{"enabled":true,"instructions":""},"uiux":{"enabled":true,"mode":"po","instructions":""},"tester":{"enabled":true,"mode":"po","instructions":""},"approve":{"enabled":true,"instructions":""},"merge":{"enabled":true,"instructions":""}}'),
        ('Việc nhỏ / sửa nhanh',
         'Dùng khi sửa nhỏ, đã rõ (đổi chữ, chỉnh nhỏ, cấu hình): bỏ kiểm giao diện và kiểm thử, vẫn soát code và người duyệt.',
         ARRAY['Task']::VARCHAR(20)[],
         '{"spec":{"enabled":true,"instructions":""},"code":{"enabled":true,"instructions":""},"review":{"enabled":true,"instructions":""},"uiux":{"enabled":false,"mode":"off","instructions":""},"tester":{"enabled":false,"mode":"off","instructions":""},"approve":{"enabled":true,"instructions":""},"merge":{"enabled":true,"instructions":""}}'),
        ('Bug gấp',
         'Dùng khi sửa lỗi gấp đã rõ chỗ hỏng: bỏ bước PO viết yêu cầu, Dev sửa luôn; vẫn soát code, kiểm thử và người duyệt.',
         ARRAY['Bug']::VARCHAR(20)[],
         '{"spec":{"enabled":false,"instructions":""},"code":{"enabled":true,"instructions":""},"review":{"enabled":true,"instructions":""},"uiux":{"enabled":true,"mode":"po","instructions":""},"tester":{"enabled":true,"mode":"po","instructions":""},"approve":{"enabled":true,"instructions":""},"merge":{"enabled":true,"instructions":""}}'),
        ('Không code',
         'Dùng cho việc không phải viết code (tài liệu, số liệu, việc người tự làm): Agent Dev không nhận việc.',
         ARRAY[]::VARCHAR(20)[],
         '{"spec":{"enabled":true,"instructions":""},"code":{"enabled":false,"instructions":""},"review":{"enabled":true,"instructions":""},"uiux":{"enabled":true,"mode":"po","instructions":""},"tester":{"enabled":true,"mode":"po","instructions":""},"approve":{"enabled":true,"instructions":""},"merge":{"enabled":true,"instructions":""}}')
      ) AS t(name, when_to_use, default_for, steps)
      WHERE NOT EXISTS (SELECT 1 FROM "agent_workflow" w WHERE lower(w."name") = lower(t.name));
    END IF;
  END IF;
END $$;
