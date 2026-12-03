// node:test — chạy: node --import tsx --test src/lib/work-item-manager-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  defaultManagerByHuman,
  effectiveManager,
  firstHuman,
  MANAGER_BOT_DENIED,
  MANAGER_LOCKED_DENIED,
  MANAGER_SYSTEM_DENIED,
  isSystemAccount,
  managerOnAssigneeChange,
  managerOnCreate,
  managerProblem,
  usesManager,
} from "./work-item-manager-model";

const human = (id: string) => ({ id, isBot: false });
const bot = (id: string) => ({ id, isBot: true });

test("usesManager: US / Task / Bug / không loại → có ô; Epic / Deal → không (không phân biệt hoa thường)", () => {
  for (const name of ["Story", "Task", "Bug", null, undefined, ""]) assert.equal(usesManager(name), true, String(name));
  for (const name of ["Epic", "epic", "Deal", " DEAL "]) assert.equal(usesManager(name), false, name);
});

test("defaultManagerByHuman: PIC là người → PIC; PIC là bot / trống → người tạo", () => {
  assert.equal(defaultManagerByHuman("u-creator", human("u-pic")), "u-pic");
  assert.equal(defaultManagerByHuman("u-creator", bot("b-dev")), "u-creator");
  assert.equal(defaultManagerByHuman("u-creator", null), "u-creator");
});

test("firstHuman: bỏ null / bot, lấy người thật đầu tiên; không có → null", () => {
  assert.equal(firstHuman([null, bot("b-po"), human("u-pic"), human("u-2")]), "u-pic");
  assert.equal(firstHuman([undefined, bot("b-po")]), null);
  assert.equal(firstHuman([]), null);
});

test("managerOnCreate: người tạo — theo PIC (người) hoặc chính người tạo", () => {
  const base = { explicit: undefined, creator: human("u-me"), botFallbacks: [human("u-ignored")] };
  assert.equal(managerOnCreate({ ...base, assignee: human("u-lan") }), "u-lan");
  assert.equal(managerOnCreate({ ...base, assignee: bot("b-dev") }), "u-me");
  assert.equal(managerOnCreate({ ...base, assignee: null }), "u-me");
});

test("managerOnCreate: bot tạo — PIC dự án → người phụ trách việc cha → người giao việc cha; không có ai → trống", () => {
  const base = { explicit: undefined, creator: bot("b-po"), assignee: bot("b-dev") };
  assert.equal(managerOnCreate({ ...base, botFallbacks: [human("u-pic"), human("u-parent-mgr")] }), "u-pic");
  assert.equal(managerOnCreate({ ...base, botFallbacks: [null, human("u-parent-mgr"), human("u-assigner")] }), "u-parent-mgr");
  assert.equal(managerOnCreate({ ...base, botFallbacks: [bot("b-pic"), null, human("u-assigner")] }), "u-assigner");
  assert.equal(managerOnCreate({ ...base, botFallbacks: [null, bot("b-x")] }), null);
  // Bot giao PIC là người: vẫn theo danh sách dự phòng (không lấy PIC).
  assert.equal(managerOnCreate({ ...base, assignee: human("u-lan"), botFallbacks: [] }), null);
});

test("managerOnCreate: giá trị form gửi kèm luôn thắng — kể cả null (để trống có chủ đích)", () => {
  assert.equal(managerOnCreate({ explicit: "u-chosen", creator: human("u-me"), assignee: human("u-lan"), botFallbacks: [] }), "u-chosen");
  assert.equal(managerOnCreate({ explicit: null, creator: human("u-me"), assignee: human("u-lan"), botFallbacks: [] }), null);
  assert.equal(managerOnCreate({ explicit: "u-chosen", creator: bot("b-po"), assignee: null, botFallbacks: [human("u-pic")] }), "u-chosen");
});

test("managerOnAssigneeChange: người đổi PIC khi ô trống → PIC mới (người) hoặc người đổi (PIC mới là bot)", () => {
  const base = { currentManagerId: null, managerInPatch: false, previousAssigneeId: "u-old", actor: human("u-me") };
  assert.equal(managerOnAssigneeChange({ ...base, nextAssignee: bot("b-dev") }), "u-me");
  assert.equal(managerOnAssigneeChange({ ...base, nextAssignee: human("u-lan") }), "u-lan");
});

test("managerOnAssigneeChange: không ghi đè, không tự điền khi bỏ giao / PIC không đổi / bot sửa / form có gửi", () => {
  const base = { currentManagerId: null, managerInPatch: false, previousAssigneeId: "u-old", actor: human("u-me"), nextAssignee: bot("b-dev") };
  assert.equal(managerOnAssigneeChange({ ...base, currentManagerId: "u-boss" }), undefined);
  assert.equal(managerOnAssigneeChange({ ...base, nextAssignee: null }), undefined);
  assert.equal(managerOnAssigneeChange({ ...base, previousAssigneeId: "b-dev" }), undefined);
  assert.equal(managerOnAssigneeChange({ ...base, actor: bot("b-po") }), undefined);
  assert.equal(managerOnAssigneeChange({ ...base, managerInPatch: true }), undefined);
});

test("managerProblem: bot → câu báo bot; tài khoản khoá → câu báo khoá; người thật đang hoạt động → null", () => {
  assert.equal(managerProblem({ isBot: true, locked: false }), MANAGER_BOT_DENIED);
  assert.equal(managerProblem({ isBot: true, locked: true }), MANAGER_BOT_DENIED);
  assert.equal(managerProblem({ isBot: false, locked: true }), MANAGER_LOCKED_DENIED);
  assert.equal(managerProblem({ isBot: false, locked: false }), null);
});

test("effectiveManager: subtask có riêng → của subtask; trống → của việc cha; cả hai trống → null", () => {
  assert.equal(effectiveManager("u-sub", "u-parent"), "u-sub");
  assert.equal(effectiveManager(null, "u-parent"), "u-parent");
  assert.equal(effectiveManager(undefined, null), null);
  const lan = { username: "lan", name: "Lan" };
  assert.equal(effectiveManager(null, lan), lan);
});

test("tài khoản hệ thống (admin / role SYSTEM) không làm người phụ trách", () => {
  assert.equal(isSystemAccount({ role: "ADMIN", username: "admin" }), true);
  assert.equal(isSystemAccount({ role: "SYSTEM", username: "tro-ly-thang" }), true);
  assert.equal(isSystemAccount({ role: "ADMIN", username: "thang.dang" }), false);
  assert.equal(managerProblem({ isBot: false, isSystem: true, locked: false }), MANAGER_SYSTEM_DENIED);
});
