-- ⚠️ KHÔNG CHẠY – thay bằng OGS-131 (Thiên An chốt 11/12: không tạo space "Dự án khách hàng" / KH; dự án khách + task của staff
-- chuyển vào space "Clients" (mã CRM) bằng file prisma/sql/manual/ogs-131-move-to-clients.sql). Giữ file này chỉ để tham khảo.
--
-- Ogs OS — OGS-118: chuyển 21 dự án khách (PRJ001 → PRJ021) và task của nhân viên ra khỏi space phát triển "OGS AI OS"
-- sang space "Dự án khách hàng". Space OGS AI OS chỉ còn việc xây phần mềm OS (việc của agent + việc build của Admin).
--
-- FILE CHẠY TAY — nằm trong prisma/sql/manual/ nên phát hành KHÔNG tự chạy. ADMIN chạy (Agent không chạy), staging trước rồi production.
--
-- TRƯỚC KHI CHẠY
--   1. PR OGS-118 đã gộp + đã nhập xong 21 dự án (OGS-112 / OGS-115: "OGS AI OS" đã là PRJ000, khách là PRJ001 → PRJ021).
--   2. Admin tạo space "Dự án khách hàng" bằng nút Tạo space (khoá mặc định KH) — tạo bằng giao diện để space có đủ loại việc /
--      vai trò mặc định. Chưa có space này → file dừng ở bước kiểm, không sửa gì.
--   3. Sửa 3 dòng CẤU HÌNH ngay dưới đây nếu cần (khoá space nguồn / đích, dry_run).
--
-- CÁCH CHẠY (dùng psql để thấy bảng báo cáo cuối file):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/ogs-118-move-customer-projects.sql
--   Lần 1: để dry_run = true → chỉ in báo cáo (mã cũ → mã mới, dự án, trạng thái), dữ liệu KHÔNG đổi. Xem kỹ bảng báo cáo.
--   Lần 2: đổi dry_run = false → chuyển thật (cùng báo cáo). Chạy lại lần nữa: không chuyển lặp, chỉ báo "đã chuyển".
--
-- FILE LÀM GÌ (1 transaction — lỗi ở bất kỳ bước nào → không sửa gì)
--   Kiểm: có space nguồn + đích (khác nhau); có PRJ018 (ở nguồn, hoặc ở đích nếu đã chuyển); dự án "OGS AI OS" không còn giữ mã
--         PRJ001–021; không có mã PRJ001–021 trùng giữa 2 space; mã ngoài (externalKey) của việc chuyển không trùng ở đích.
--   Dự án PRJ001 → PRJ021: sang space đích, giữ mã PRJ, khách + liên kết khách–dự án. Bộ đếm PRJ của space đích = GREATEST(cũ, mã lớn
--         nhất). Epic / mốc của các dự án này đi theo dự án (cùng mọi việc con) — dự án = epic + việc của nó.
--   Task chuyển: TASK-0077 · TASK-0082 → TASK-0092 · mọi việc khác (không phải Epic) của space nguồn có người làm là NHÂN VIÊN (người
--         thật, không phải Admin, không phải agent) · việc con của epic thuộc 21 dự án.
--   Dự án đích của task: TASK-0082 → 0092 → PRJ018 (Elmich) · task đang thuộc dự án PRJ001–021 → giữ dự án đó · còn lại → không gắn
--         dự án (dòng "KHÔNG GẮN DỰ ÁN" trong báo cáo — Admin gắn tay). Việc thuộc dự án qua Epic cha: gắn PRJ018 = đặt Epic cha là epic
--         đầu tiên của PRJ018 (chưa có epic nào → tạo 1 epic "Việc chuyển từ OGS AI OS" trong dự án).
--   Mỗi việc chuyển: GIỮ mã TASK-####, bình luận, lịch sử, người làm, người phụ trách, người duyệt. Cấp mã mới theo dãy KEY-n của space
--         đích (link cũ dạng OGS-n không còn đúng — Thiên An đã chấp nhận; subtask cũng cấp số mới). BỎ sprint, Epic cha (trừ epic của
--         dự án đi theo), nhãn của space cũ, phiên bản (release), security level, stage CRM. Loại việc đổi sang loại cùng tên của space
--         đích. Trạng thái giữ nguyên; loại việc ở đích giới hạn trạng thái mà không có trạng thái này → trạng thái đầu tiên cùng nhóm
--         (Cần làm / Đang làm / Xong).
--   Người liên quan (người làm, phụ trách, tạo, duyệt, PIC + thành viên dự án) chưa là thành viên space đích → thêm làm Thành viên để
--         vẫn mở được việc.
--   KHÔNG xoá task nào.

BEGIN;

-- ===================== CẤU HÌNH — Admin sửa ở đây =====================
CREATE TEMP TABLE ogs118_settings ON COMMIT DROP AS
SELECT
  'OGS'::text AS source_space_key,  -- space phát triển (OGS AI OS) — khoá space nguồn
  'KH'::text  AS target_space_key,  -- space "Dự án khách hàng" — khoá space đích
  true        AS dry_run;           -- true = chỉ in báo cáo, không sửa · false = chuyển thật
-- =======================================================================

CREATE TEMP TABLE ogs118_report (
  seq        serial PRIMARY KEY,
  muc        text,   -- Kiểm / Dự án / Epic / Task / Đã chuyển / KHÔNG GẮN DỰ ÁN / Thành viên
  ma_cu      text,   -- OGS-n (mã cũ) / mã dự án
  ma_moi     text,   -- KH-n (mã mới)
  task_code  text,   -- TASK-#### (giữ nguyên)
  tieu_de    text,
  du_an      text,
  trang_thai text,   -- cũ → mới
  ghi_chu    text
) ON COMMIT DROP;

DO $$
DECLARE
  v_src_key  text;
  v_dst_key  text;
  v_dry      boolean;
  v_src      varchar(30);
  v_dst      varchar(30);
  v_dst_epic_type varchar(30);
  v_dst_task_type varchar(30);
  v_prj18    record;
  v_next     int;
  v_count    int;
  v_report   jsonb;
  r          record;
  v_codes    text[] := ARRAY(SELECT 'PRJ' || lpad(n::text, 3, '0') FROM generate_series(1, 21) n);
  v_named    text[] := ARRAY['TASK-0077'] || ARRAY(SELECT 'TASK-' || lpad(n::text, 4, '0') FROM generate_series(82, 92) n);
  v_elmich   text[] := ARRAY(SELECT 'TASK-' || lpad(n::text, 4, '0') FROM generate_series(82, 92) n);
  v_type     varchar(30);
  v_status   text;
  v_allowed  jsonb;
  v_parent   varchar(30);
  v_sub      record;
BEGIN
  SELECT upper(trim(source_space_key)), upper(trim(target_space_key)), dry_run INTO v_src_key, v_dst_key, v_dry FROM ogs118_settings;

  -- ---------- Kiểm điều kiện (sai → dừng, không sửa gì) ----------
  SELECT "id" INTO v_src FROM "space" WHERE upper("key") = v_src_key;
  IF v_src IS NULL THEN RAISE EXCEPTION 'OGS-118: không thấy space nguồn có khoá "%" — sửa source_space_key', v_src_key; END IF;
  SELECT "id" INTO v_dst FROM "space" WHERE upper("key") = v_dst_key;
  IF v_dst IS NULL THEN
    RAISE EXCEPTION 'OGS-118: chưa có space đích khoá "%" — Admin tạo space "Dự án khách hàng" bằng nút Tạo space rồi chạy lại', v_dst_key;
  END IF;
  IF v_src = v_dst THEN RAISE EXCEPTION 'OGS-118: space nguồn và đích trùng nhau (%)', v_src_key; END IF;

  SELECT "id", "spaceId", "name" INTO v_prj18 FROM "space_project"
   WHERE "spaceId" IN (v_src, v_dst) AND upper("projectCode") = 'PRJ018' ORDER BY ("spaceId" = v_src) DESC LIMIT 1;
  IF v_prj18 IS NULL THEN
    RAISE EXCEPTION 'OGS-118: chưa có dự án PRJ018 (Elmich) ở space % — nhập xong 21 dự án (OGS-112) rồi chạy lại. Không sửa gì.', v_src_key;
  END IF;

  IF EXISTS (SELECT 1 FROM "space_project" WHERE "spaceId" = v_src AND "name" ILIKE 'OGS AI OS%' AND upper("projectCode") = ANY (v_codes)) THEN
    RAISE EXCEPTION 'OGS-118: dự án "OGS AI OS" vẫn giữ mã PRJ001–021 — đổi sang PRJ000 trước (OGS-115). Không sửa gì.';
  END IF;

  SELECT string_agg(s."projectCode", ', ') INTO v_status
    FROM "space_project" s JOIN "space_project" d ON d."spaceId" = v_dst AND upper(d."projectCode") = upper(s."projectCode") AND d."id" <> s."id"
   WHERE s."spaceId" = v_src AND upper(s."projectCode") = ANY (v_codes);
  IF v_status IS NOT NULL THEN
    RAISE EXCEPTION 'OGS-118: mã dự án đã có ở space đích: % — dừng, không sửa gì', v_status;
  END IF;

  SELECT "id" INTO v_dst_epic_type FROM "work_item_type" WHERE "spaceId" = v_dst AND lower("name") = 'epic' ORDER BY "sortOrder" LIMIT 1;
  SELECT "id" INTO v_dst_task_type FROM "work_item_type" WHERE "spaceId" = v_dst AND lower("name") = 'task' ORDER BY "sortOrder" LIMIT 1;

  -- Phần sửa nằm trong khối riêng: dry_run → huỷ khối này ở cuối (mọi thay đổi bỏ), giữ lại báo cáo.
  BEGIN
    -- Khoá dãy KEY-n của space đích như app (src/lib/work-item-create.ts nextTaskNumber) → không trùng số với người đang tạo việc.
    PERFORM pg_advisory_xact_lock(hashtext('task-number:' || v_dst));
    SELECT GREATEST(
      COALESCE((SELECT MAX("taskNumber") FROM "work_item" WHERE "spaceId" = v_dst), 0),
      COALESCE((SELECT MAX(st."taskNumber") FROM "subtask" st JOIN "work_item" w ON w."id" = st."workItemId" WHERE w."spaceId" = v_dst), 0)
    ) + 1 INTO v_next;

    -- ---------- Dự án PRJ001 → PRJ021 ----------
    CREATE TEMP TABLE ogs118_projects ON COMMIT DROP AS
      SELECT "id", "projectCode", "name" FROM "space_project" WHERE "spaceId" = v_src AND upper("projectCode") = ANY (v_codes);

    INSERT INTO ogs118_report (muc, ma_cu, du_an, ghi_chu)
      SELECT 'Đã chuyển', "projectCode", "name", 'dự án đã ở space đích — bỏ qua'
        FROM "space_project" WHERE "spaceId" = v_dst AND upper("projectCode") = ANY (v_codes) ORDER BY "projectCode";
    INSERT INTO ogs118_report (muc, ma_cu, du_an, ghi_chu)
      SELECT 'Dự án', "projectCode", "name", 'chuyển sang ' || v_dst_key || ' (giữ mã, khách, liên kết khách–dự án)' FROM ogs118_projects ORDER BY "projectCode";

    UPDATE "space_project" SET "spaceId" = v_dst, "updatedAt" = now() WHERE "id" IN (SELECT "id" FROM ogs118_projects);

    INSERT INTO "crm_code_counter" ("spaceId", "key", "value", "updatedAt")
    VALUES (
      v_dst, 'PRJ',
      COALESCE((SELECT MAX(CAST(substr("projectCode", 4) AS BIGINT))::int FROM "space_project"
                WHERE "spaceId" = v_dst AND "projectCode" ~ '^PRJ[0-9]+$'), 0),
      now()
    )
    ON CONFLICT ("spaceId", "key") DO UPDATE SET "value" = GREATEST("crm_code_counter"."value", EXCLUDED."value"), "updatedAt" = now();

    -- ---------- Chọn việc cần chuyển ----------
    -- kind: epic = epic / mốc của dự án chuyển; task = việc. project_id = dự án đích (null = không gắn dự án).
    CREATE TEMP TABLE ogs118_items (
      id varchar(30) PRIMARY KEY, kind text, reason text, project_id varchar(30), keep_parent boolean DEFAULT false
    ) ON COMMIT DROP;

    -- Epic / mốc của 21 dự án (dự án = epic + việc của nó).
    INSERT INTO ogs118_items (id, kind, reason, project_id)
      SELECT w."id", 'epic', 'epic của dự án', pe."projectId"
        FROM "work_item" w JOIN "space_project_epic" pe ON pe."workItemId" = w."id"
       WHERE w."spaceId" = v_src AND pe."projectId" IN (SELECT "id" FROM ogs118_projects UNION SELECT "id" FROM "space_project" WHERE "spaceId" = v_dst);

    -- Việc con của các epic đó → giữ Epic cha (đi cùng) = giữ dự án.
    INSERT INTO ogs118_items (id, kind, reason, project_id, keep_parent)
      SELECT w."id", 'task', 'thuộc dự án ' || p."projectCode", e.project_id, true
        FROM "work_item" w JOIN ogs118_items e ON e.id = w."parentId" AND e.kind = 'epic'
        JOIN "space_project" p ON p."id" = e.project_id
       WHERE w."spaceId" = v_src
      ON CONFLICT (id) DO NOTHING;

    -- TASK-0077, TASK-0082 → 0092 (nêu đích danh).
    INSERT INTO ogs118_items (id, kind, reason)
      SELECT w."id", 'task', 'nêu đích danh' FROM "work_item" w WHERE w."spaceId" = v_src AND w."task_code" = ANY (v_named)
      ON CONFLICT (id) DO NOTHING;

    -- Mọi việc khác (không phải Epic) có người làm là NHÂN VIÊN: người thật, không phải Admin, không phải agent / tài khoản hệ thống.
    INSERT INTO ogs118_items (id, kind, reason)
      SELECT w."id", 'task', 'người làm là nhân viên'
        FROM "work_item" w
        JOIN "user" u ON u."id" = w."assigneeId"
        LEFT JOIN "work_item_type" t ON t."id" = w."typeId"
       WHERE w."spaceId" = v_src
         AND (t."name" IS NULL OR lower(t."name") <> 'epic')
         AND u."role" NOT IN ('ADMIN', 'SYSTEM')
         AND NOT EXISTS (SELECT 1 FROM "agent_token" a WHERE a."userId" = u."id")
      ON CONFLICT (id) DO NOTHING;

    -- Dự án đích: TASK-0082 → 0092 → PRJ018; task đang thuộc dự án PRJ001–021 (qua Epic cha) → giữ.
    UPDATE ogs118_items i SET project_id = v_prj18."id"
      FROM "work_item" w WHERE w."id" = i.id AND i.kind = 'task' AND w."task_code" = ANY (v_elmich);
    UPDATE ogs118_items i SET keep_parent = (i.project_id IS NOT NULL AND pe."projectId" = i.project_id)
      FROM "work_item" w LEFT JOIN "space_project_epic" pe ON pe."workItemId" = w."parentId"
     WHERE w."id" = i.id AND i.kind = 'task' AND w."task_code" = ANY (v_elmich);

    -- Mã ngoài (import Jira…) là duy nhất theo space → trùng ở đích thì dừng.
    SELECT string_agg(w."externalKey", ', ') INTO v_status
      FROM ogs118_items i JOIN "work_item" w ON w."id" = i.id
      JOIN "work_item" d ON d."spaceId" = v_dst AND d."externalKey" = w."externalKey"
     WHERE w."externalKey" IS NOT NULL;
    IF v_status IS NOT NULL THEN RAISE EXCEPTION 'OGS-118: mã ngoài đã có ở space đích: % — dừng, không sửa gì', v_status; END IF;

    -- Đã chuyển ở lần chạy trước.
    INSERT INTO ogs118_report (muc, ma_cu, ma_moi, task_code, tieu_de, ghi_chu)
      SELECT 'Đã chuyển', NULL, v_dst_key || '-' || w."taskNumber", w."task_code", w."title", 'đã ở space đích — bỏ qua'
        FROM "work_item" w WHERE w."spaceId" = v_dst AND w."task_code" = ANY (v_named) ORDER BY w."task_code";

    -- ---------- Chuyển epic trước (để việc con giữ được Epic cha) rồi tới task ----------
    FOR r IN
      SELECT i.*, w."taskNumber" AS old_no, w."task_code", w."title", w."status"::text AS status, w."typeId", w."parentId",
             t."name" AS type_name
        FROM ogs118_items i JOIN "work_item" w ON w."id" = i.id LEFT JOIN "work_item_type" t ON t."id" = w."typeId"
       ORDER BY (i.kind = 'epic') DESC, w."task_code" NULLS LAST, w."createdAt"
    LOOP
      -- Loại việc cùng tên ở đích (không có → Epic / Task của đích).
      SELECT d."id" INTO v_type FROM "work_item_type" d
       WHERE d."spaceId" = v_dst AND lower(d."name") = lower(r.type_name) ORDER BY d."sortOrder" LIMIT 1;
      IF v_type IS NULL THEN v_type := CASE WHEN r.kind = 'epic' THEN v_dst_epic_type ELSE v_dst_task_type END; END IF;

      -- Trạng thái: giữ nguyên; loại việc ở đích giới hạn trạng thái (workflowStatuses) mà không có → trạng thái đầu tiên cùng nhóm.
      v_status := r.status;
      SELECT CASE WHEN "workflowStatuses" ~ '^\s*\[' THEN "workflowStatuses"::jsonb END INTO v_allowed FROM "work_item_type" WHERE "id" = v_type;
      IF v_allowed IS NOT NULL AND jsonb_array_length(v_allowed) > 0 AND NOT (v_allowed ? r.status) THEN
        SELECT s INTO v_status FROM jsonb_array_elements_text(v_allowed) s
         WHERE s IN ('TODO', 'IN_PROGRESS', 'IN_REVIEW', 'BLOCKED', 'DONE', 'CANCELLED')
           AND (CASE WHEN s IN ('DONE', 'CANCELLED') THEN 3 WHEN s = 'TODO' THEN 1 ELSE 2 END)
             = (CASE WHEN r.status IN ('DONE', 'CANCELLED') THEN 3 WHEN r.status = 'TODO' THEN 1 ELSE 2 END)
         LIMIT 1;
        v_status := COALESCE(v_status, r.status);
      END IF;

      -- Epic cha: epic của dự án đi cùng → giữ; việc phải vào PRJ018 mà Epic cha không thuộc PRJ018 → epic đầu tiên của PRJ018
      -- (chưa có → tạo 1 epic trong dự án); còn lại → bỏ.
      v_parent := NULL;
      IF r.kind = 'epic' OR r.keep_parent THEN
        v_parent := CASE WHEN r.kind = 'epic' THEN NULL ELSE r."parentId" END;
      ELSIF r.project_id IS NOT NULL THEN
        SELECT pe."workItemId" INTO v_parent FROM "space_project_epic" pe JOIN "work_item" e ON e."id" = pe."workItemId"
         WHERE pe."projectId" = r.project_id AND e."spaceId" = v_dst
         ORDER BY pe."sortOrder", e."createdAt" LIMIT 1;
        IF v_parent IS NULL THEN
          v_parent := 'ogs118' || substr(md5(r.project_id || clock_timestamp()::text), 1, 20);
          INSERT INTO "work_item" ("id", "title", "typeId", "spaceId", "taskNumber", "status", "createdAt", "updatedAt")
            VALUES (v_parent, 'Việc chuyển từ OGS AI OS', v_dst_epic_type, v_dst, v_next, 'TODO', now(), now());
          INSERT INTO "space_project_epic" ("workItemId", "projectId", "sortOrder") VALUES (v_parent, r.project_id, 0);
          INSERT INTO ogs118_report (muc, ma_moi, tieu_de, du_an, ghi_chu)
            SELECT 'Epic', v_dst_key || '-' || v_next, 'Việc chuyển từ OGS AI OS', p."projectCode" || ' ' || p."name", 'tạo mới để gắn việc vào dự án'
              FROM "space_project" p WHERE p."id" = r.project_id;
          v_next := v_next + 1;
        END IF;
      END IF;

      UPDATE "work_item" SET
        "spaceId" = v_dst,
        "taskNumber" = v_next,
        "typeId" = v_type,
        "sprintId" = NULL,
        "parentId" = v_parent,
        "releaseId" = NULL,
        "affectsVersionId" = NULL,
        "securityLevelId" = NULL,
        "stageId" = NULL,
        "status" = v_status::"WorkItemStatus",
        "blocked_reason" = CASE WHEN v_status = 'BLOCKED' THEN "blocked_reason" ELSE NULL END,
        "updatedAt" = now()
      WHERE "id" = r.id;

      -- Nhãn của space cũ (bảng nối ẩn của Prisma: A = nhãn, B = việc).
      DELETE FROM "_WorkItemLabels" wl USING "label" l WHERE wl."A" = l."id" AND wl."B" = r.id AND l."spaceId" <> v_dst;
      -- Bug gắn việc đi theo space của việc.
      UPDATE "bug" SET "spaceId" = v_dst WHERE "workItemId" = r.id;

      INSERT INTO ogs118_report (muc, ma_cu, ma_moi, task_code, tieu_de, du_an, trang_thai, ghi_chu)
        VALUES (
          CASE WHEN r.kind = 'epic' THEN 'Epic' WHEN r.project_id IS NULL THEN 'KHÔNG GẮN DỰ ÁN' ELSE 'Task' END,
          v_src_key || '-' || r.old_no, v_dst_key || '-' || v_next, r."task_code", r."title",
          CASE WHEN r.project_id IS NULL THEN '(chưa gắn — Admin gắn tay)' ELSE (SELECT p."projectCode" || ' ' || p."name" FROM "space_project" p WHERE p."id" = r.project_id) END,
          r.status || ' → ' || v_status, r.reason
        );
      v_next := v_next + 1;

      -- Subtask dùng chung dãy KEY-n với việc → cấp số mới ở space đích.
      FOR v_sub IN SELECT "id" FROM "subtask" WHERE "workItemId" = r.id ORDER BY "taskNumber" NULLS LAST, "createdAt" LOOP
        UPDATE "subtask" SET "taskNumber" = v_next WHERE "id" = v_sub."id";
        v_next := v_next + 1;
      END LOOP;
    END LOOP;

    -- ---------- Người liên quan chưa là thành viên space đích → thêm làm Thành viên ----------
    WITH people AS (
      SELECT unnest(ARRAY[w."assigneeId", w."managerId", w."reporterId", w."reviewer_id"]) AS uid
        FROM ogs118_items i JOIN "work_item" w ON w."id" = i.id
      UNION SELECT p."ownerId" FROM "space_project" p WHERE p."id" IN (SELECT "id" FROM ogs118_projects)
      UNION SELECT m."userId" FROM "space_project_member" m WHERE m."projectId" IN (SELECT "id" FROM ogs118_projects)
    ), added AS (
      INSERT INTO "space_member" ("id", "role", "createdAt", "spaceId", "userId")
        SELECT 'ogs118' || substr(md5(v_dst || p.uid), 1, 20), 'MEMBER', now(), v_dst, p.uid
          FROM (SELECT DISTINCT uid FROM people WHERE uid IS NOT NULL) p
        ON CONFLICT ("spaceId", "userId") DO NOTHING
        RETURNING "userId"
    )
    INSERT INTO ogs118_report (muc, tieu_de, ghi_chu)
      SELECT 'Thành viên', u."name", 'thêm vào space ' || v_dst_key || ' (vai trò Thành viên)' FROM added a JOIN "user" u ON u."id" = a."userId";

    SELECT COUNT(*) INTO v_count FROM ogs118_items;
    INSERT INTO ogs118_report (muc, ghi_chu)
      VALUES ('Kiểm', format('%s dự án · %s việc (gồm epic) · %s → %s · %s',
        (SELECT COUNT(*) FROM ogs118_projects), v_count, v_src_key, v_dst_key,
        CASE WHEN v_dry THEN 'DRY RUN — chưa sửa gì, đổi dry_run = false để chuyển thật' ELSE 'ĐÃ CHUYỂN' END));

    IF v_dry THEN
      SELECT COALESCE(jsonb_agg(to_jsonb(x) - 'seq' ORDER BY x.seq), '[]'::jsonb) INTO v_report FROM ogs118_report x;
      RAISE EXCEPTION 'OGS118_DRY_RUN';
    END IF;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'OGS118_DRY_RUN' THEN RAISE; END IF;
    -- Dry run: mọi thay đổi trong khối trên đã huỷ — ghi lại báo cáo.
    INSERT INTO ogs118_report (muc, ma_cu, ma_moi, task_code, tieu_de, du_an, trang_thai, ghi_chu)
      SELECT muc, ma_cu, ma_moi, task_code, tieu_de, du_an, trang_thai, ghi_chu
        FROM jsonb_populate_recordset(NULL::ogs118_report, v_report);
  END;
END $$;

SELECT muc, ma_cu, ma_moi, task_code, tieu_de, du_an, trang_thai, ghi_chu FROM ogs118_report ORDER BY seq;

COMMIT;
