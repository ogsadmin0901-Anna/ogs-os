-- OGS-131 (CRM-12): space CRM ("Clients") chứa cả việc làm cho khách — cần loại việc Task (task của staff, form Tạo task / Tạo nhanh,
-- Áp mẫu quy trình) và Epic (nhóm việc của dự án khách). Space CRM tạo trước đây chỉ có loại "Deal".
-- Chạy lại an toàn: chỉ thêm loại CHƯA có (so tên không phân biệt hoa thường), xếp sau các loại đang có.
-- Cùng giá trị với createSpace (src/actions/spaces.ts) và EPIC_TYPE_DEFAULTS (src/lib/epic-type.ts).

INSERT INTO "work_item_type" ("id", "name", "icon", "color", "sortOrder", "workflowStatuses", "spaceId")
SELECT substr(md5(random()::text || s."id" || v.name || clock_timestamp()::text), 1, 25),
       v.name, v.icon, v.color,
       COALESCE((SELECT MAX(x."sortOrder") FROM "work_item_type" x WHERE x."spaceId" = s."id"), -1) + 1 + v.ord,
       v.statuses, s."id"
FROM "space" s
CROSS JOIN (VALUES
  ('Epic', '⚡', '#8b5cf6', 0, '["TODO","IN_PROGRESS","DONE"]'),
  ('Task', '☑', '#3b82f6', 1, NULL)
) AS v(name, icon, color, ord, statuses)
WHERE s."type" = 'CRM'
  AND NOT EXISTS (SELECT 1 FROM "work_item_type" x WHERE x."spaceId" = s."id" AND lower(x."name") = lower(v.name));
