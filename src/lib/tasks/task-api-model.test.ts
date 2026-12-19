import { test } from "node:test";
import assert from "node:assert/strict";
import { TASK_AREA_MSG } from "./task-area-model";
import { isSameOrigin, subtaskCreateInput, taskApiErrorStatus, taskCreateInput, taskPatchInput } from "./task-api-model";

test("POST /tasks: snake_case → đầu vào hàm lõi", () => {
  assert.deepEqual(
    taskCreateInput({
      title: "Viết báo cáo",
      area: "CLIENTS",
      client_id: "c1",
      brand_id: "b1",
      project_id: "p1",
      service_id: "s1",
      pic_id: "u1",
      collaborator_id: "u2",
      due_at: "2026-12-31",
      start_at: "2026-12-20T02:00:00Z",
      source_of_growth: "Giới thiệu",
      group: "Nhóm A",
      team_id: "t1",
      is_private: true,
      workspace: "business",
      priority: "HIGH",
      status: "TODO",
    }),
    {
      input: {
        title: "Viết báo cáo",
        area: "CLIENTS",
        customerId: "c1",
        brandId: "b1",
        projectId: "p1",
        serviceId: "s1",
        assigneeId: "u1",
        collaboratorIds: ["u2"],
        deadline: "2026-12-31",
        startAt: "2026-12-20T02:00:00Z",
        sourceOfGrowth: "Giới thiệu",
        group: "Nhóm A",
        teamId: "t1",
        isPrivate: true,
        priority: "HIGH",
        status: "TODO",
      },
    },
  );
  assert.deepEqual(taskCreateInput({ due_at: "2026-12-31T10:00:00+07:00", client_id: null }), { input: { deadlineAt: "2026-12-31T10:00:00+07:00" } });
  assert.deepEqual(taskCreateInput({ parent_id: "x" }), { error: "Trường không hỗ trợ: parent_id" });
});

test("PATCH /tasks/:id: null = xoá, không đổi space / loại", () => {
  assert.deepEqual(taskPatchInput({ brand_id: null, due_at: null }), { input: { brandId: null, deadline: null, deadlineAt: null } });
  assert.deepEqual(taskPatchInput({ space_id: "s" }), { error: "Trường không hỗ trợ: space_id" });
});

test("POST /tasks/:id/subtasks", () => {
  assert.deepEqual(subtaskCreateInput({ title: "Con", pic_id: "u", due_at: "2026-12-31T10:00:00Z" }), {
    input: { title: "Con", assigneeId: "u", deadline: "2026-12-31" },
  });
  assert.deepEqual(subtaskCreateInput({ brand_id: "b" }), { error: "Trường không hỗ trợ: brand_id" });
});

test("mã HTTP theo câu lỗi + chống gọi chéo nguồn", () => {
  assert.equal(taskApiErrorStatus(TASK_AREA_MSG.areaDenied), 403);
  assert.equal(taskApiErrorStatus("Bạn chưa có quyền tạo việc ở space Clients — nhờ Owner space Clients cấp quyền"), 403);
  assert.equal(taskApiErrorStatus(TASK_AREA_MSG.customerNotFound), 404);
  assert.equal(taskApiErrorStatus("Mục này không tồn tại hoặc đã bị xoá"), 404);
  assert.equal(taskApiErrorStatus(TASK_AREA_MSG.brandRequired), 400);
  assert.equal(taskApiErrorStatus("Unauthorized"), 401);
  assert.equal(isSameOrigin(null, "os.ogs.vn"), true);
  assert.equal(isSameOrigin("https://os.ogs.vn", "os.ogs.vn"), true);
  assert.equal(isSameOrigin("https://evil.example", "os.ogs.vn"), false);
  assert.equal(isSameOrigin("not a url", "os.ogs.vn"), false);
});
