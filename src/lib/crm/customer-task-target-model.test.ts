import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CLIENTS_NO_PERMISSION,
  CLIENTS_NO_TASK_TYPE,
  CLIENTS_NOT_FOUND,
  clientsProjects,
  clientsTargetProblem,
  clientsTaskTypeId,
  customerTaskPlacementProblem,
  defaultCustomerTaskProjectId,
  pickProjectEpic,
  PROJECT_NOT_IN_CLIENTS,
  TARGET_NOT_CLIENTS,
  TYPE_NOT_TASK,
} from "./customer-task-target-model";

// OGS-150: task của khách luôn lưu vào space Clients, loại Task; dự án chỉ trong Clients.

test("loại Task của Clients: tìm theo tên, không có → null", () => {
  assert.equal(clientsTaskTypeId([{ id: "d", name: "Deal" }, { id: "t", name: "Task" }, { id: "e", name: "Epic" }]), "t");
  assert.equal(clientsTaskTypeId([{ id: "d", name: "Deal" }]), null);
  assert.equal(clientsTaskTypeId([{ id: "s", name: "User Story" }]), null);
});

test("space Clients không dùng được → lỗi rõ nguyên nhân", () => {
  const ok = { exists: true, isCrm: true, taskTypeId: "t", canCreate: true };
  assert.equal(clientsTargetProblem(ok), null);
  assert.equal(clientsTargetProblem({ ...ok, exists: false }), CLIENTS_NOT_FOUND);
  assert.equal(clientsTargetProblem({ ...ok, isCrm: false }), CLIENTS_NOT_FOUND);
  assert.equal(clientsTargetProblem({ ...ok, taskTypeId: null }), CLIENTS_NO_TASK_TYPE);
  assert.equal(clientsTargetProblem({ ...ok, canCreate: false }), CLIENTS_NO_PERMISSION);
  // Chưa có loại Task báo trước thiếu quyền (người vận hành sửa được ngay).
  assert.equal(clientsTargetProblem({ ...ok, taskTypeId: null, canCreate: false }), CLIENTS_NO_TASK_TYPE);
});

test("máy chủ chặn space khác Clients, dự án ngoài Clients, loại khác Task", () => {
  const base = { clientsSpaceId: "clients", taskTypeId: "t" };
  assert.equal(customerTaskPlacementProblem(base), null);
  assert.equal(customerTaskPlacementProblem({ ...base, targetSpaceId: "clients", typeId: "t" }), null);
  assert.equal(customerTaskPlacementProblem({ ...base, projectSpaceId: "clients" }), null);
  assert.equal(customerTaskPlacementProblem({ ...base, targetSpaceId: "ogs-ai-os" }), TARGET_NOT_CLIENTS);
  assert.equal(customerTaskPlacementProblem({ ...base, projectSpaceId: "ogs-ai-os" }), PROJECT_NOT_IN_CLIENTS);
  assert.equal(customerTaskPlacementProblem({ ...base, typeId: "story" }), TYPE_NOT_TASK);
});

test("ô Dự án chỉ có dự án trong Clients", () => {
  const list = [
    { id: "a", spaceId: "clients" },
    { id: "b", spaceId: "ogs-ai-os" },
    { id: "c", spaceId: "clients" },
  ];
  assert.deepEqual(clientsProjects(list, "clients").map((p) => p.id), ["a", "c"]);
  assert.deepEqual(clientsProjects(list, "khac"), []);
});

test("dự án chọn sẵn: đúng 1 dự án → chọn; 0 hoặc nhiều → để trống", () => {
  assert.equal(defaultCustomerTaskProjectId([{ id: "a" }]), "a");
  assert.equal(defaultCustomerTaskProjectId([]), "");
  assert.equal(defaultCustomerTaskProjectId([{ id: "a" }, { id: "b" }]), "");
});

test("nhóm việc: 1 nhóm tự chọn + ẩn ô; nhiều nhóm hiện ô; chưa có nhóm thì bỏ dự án tự chọn", () => {
  assert.deepEqual(pickProjectEpic([{ id: "e1" }], true), { epicId: "e1", showEpicField: false, dropProject: false });
  assert.deepEqual(pickProjectEpic([{ id: "e1" }], false), { epicId: "e1", showEpicField: false, dropProject: false });
  assert.deepEqual(pickProjectEpic([{ id: "e1" }, { id: "e2" }], true), { epicId: "", showEpicField: true, dropProject: false });
  assert.deepEqual(pickProjectEpic([], true), { epicId: "", showEpicField: false, dropProject: true });
  // Người dùng tự chọn dự án chưa có nhóm → giữ dự án, hiện ô kèm lời báo (không âm thầm đổi lựa chọn).
  assert.deepEqual(pickProjectEpic([], false), { epicId: "", showEpicField: true, dropProject: false });
});
