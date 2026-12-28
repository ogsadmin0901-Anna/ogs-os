import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { OPEN_ASSIGNEE_MSG, assignsAnyone, decideOpenAssignee, mergeAssignees } from "./open-assignee-model";

const read = (...parts: string[]) => readFileSync(join(__dirname, ...parts), "utf8");

test("OGS-375: chỉ vai CEO / Quản lý (mgr) V6.3 giao được cho người cả công ty", () => {
  assert.equal(assignsAnyone({ roleKeys: ["v63_ceo"] }), true);
  assert.equal(assignsAnyone({ roleKeys: ["v63_mgr"] }), true);
  assert.equal(assignsAnyone({ roleKeys: ["v63_staff", "v63_mgr"] }), true);
  // Vai khác giữ luật cũ (AC3).
  assert.equal(assignsAnyone({ roleKeys: ["v63_staff"] }), false);
  assert.equal(assignsAnyone({ roleKeys: ["v63_fin"] }), false);
  assert.equal(assignsAnyone({ roleKeys: ["v63_ppl", "v63_finppl"] }), false);
  assert.equal(assignsAnyone({ roleKeys: [] }), false);
  // Vai cũ / vai Quản lý trong space (key "manager") không tính.
  assert.equal(assignsAnyone({ roleKeys: ["ceo", "manager", "admin"] }), false);
});

test("OGS-375: người được giao — thành viên giữ, chưa ở space thì thêm vào (space thường) / chặn kèm tên (HR & FIN)", () => {
  assert.deepEqual(decideOpenAssignee({ accepted: true, user: { name: "Toàn" }, spaceType: "HR_FIN" }), { kind: "ok" });
  assert.deepEqual(decideOpenAssignee({ accepted: false, user: { name: "Toàn" }, spaceType: "SCRUM" }), { kind: "join" });
  assert.deepEqual(decideOpenAssignee({ accepted: false, user: { name: "Toàn" }, spaceType: "CRM" }), { kind: "join" });
  assert.deepEqual(decideOpenAssignee({ accepted: false, user: { name: "Toàn" }, spaceType: "HR_FIN" }), {
    kind: "error",
    message: "Toàn chưa ở space này — thêm vào space trước",
  });
  // Không có / đã khoá / bot → lỗi cũ.
  assert.deepEqual(decideOpenAssignee({ accepted: false, user: null, spaceType: "SCRUM" }), { kind: "error", message: null });
  assert.equal(OPEN_ASSIGNEE_MSG.notInHrFin("{name}"), "{name} chưa ở space này — thêm vào space trước");
});

test("OGS-375: danh sách người nhận gộp, bỏ trùng, xếp theo tên", () => {
  const list = mergeAssignees(
    [
      { id: "b", name: "Bình" },
      { id: "s", name: "Sang" },
      { id: "a", name: "An" },
    ],
    [
      { id: "s", name: "Sang" },
      { id: "x", name: "Agent Dev" },
    ],
  );
  assert.deepEqual(list.map((p) => p.id), ["x", "a", "b", "s"]);
});

test("OGS-375: nối dây — ô người nhận + máy chủ kiểm lúc lưu", () => {
  const actions = read("..", "..", "actions", "quick-create.ts");
  assert.match(actions, /assignees: open \? await withAgentsForSpace\(id, mergeAssignees\(/);
  const create = read("..", "work-item-create.ts");
  // Chỉ hàm tạo lõi gửi openAssignee; máy chủ kiểm lại vai (canAssignAnyone).
  assert.match(create, /opts\.openAssignee === true && \(await canAssignAnyone\(session\)\)/);
  assert.match(create, /tx\.taskActivity\.create\(\{ data: \{ workItemId: item\.id, userId: plan\.session\.user\.id, field: SPACE_JOIN_HISTORY_FIELD/);
  const core = read("create-task-core.ts");
  assert.match(core, /openAssignee: !isAiCaller\(\) && assignsAnyone\(actor\)/);
  // Người phối hợp / người duyệt vẫn kiểm thành viên.
  assert.match(create, /assertSpaceMemberIds\(spaceId, input\.collaboratorIds, "Người phối hợp"\)/);
  assert.match(create, /assertOptionalSpaceMemberUser\(spaceId, input\.reviewerId, "Người duyệt"\)/);
});
