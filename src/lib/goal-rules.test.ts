// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/goal-rules.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canDeleteGoal,
  canEditGoal,
  canEditKeyResult,
  canModifyGoalNote,
  canModifyGoalUpdate,
  canWriteGoalNotes,
  GOAL_OWNERSHIP_MAX_DEPTH,
  goalAccessMap,
  isOwnGoal,
  type GoalGrants,
  type GoalOwnership,
} from "@/lib/goal-rules";

const NONE: GoalGrants = { editOthers: false, editOwn: false, deleteOthers: false, deleteOwn: false };
const OWN_ONLY: GoalGrants = { ...NONE, editOwn: true, deleteOwn: true };
const OTHERS_ONLY: GoalGrants = { ...NONE, editOthers: true, deleteOthers: true };

const goal = (id: string, over: Partial<GoalOwnership> = {}): GoalOwnership => ({
  id,
  parentId: null,
  ownerId: null,
  createdById: null,
  ...over,
});
const noParent = () => undefined;

test("của mình = PIC hoặc người tạo", () => {
  assert.equal(isOwnGoal("me", goal("g", { ownerId: "me", createdById: "x" }), noParent), true);
  assert.equal(isOwnGoal("me", goal("g", { ownerId: "x", createdById: "me" }), noParent), true);
  assert.equal(isOwnGoal("me", goal("g", { ownerId: "x", createdById: "y" }), noParent), false);
  // Chỉ có người tạo (chưa gán PIC) → của người tạo.
  assert.equal(isOwnGoal("me", goal("g", { createdById: "me" }), noParent), true);
});

test("goal con: theo PIC / người tạo của chính nó; không ai → theo goal cha gần nhất", () => {
  const root = goal("root", { ownerId: "me" });
  const mid = goal("mid", { parentId: "root" }); // không PIC, không người tạo
  const leaf = goal("leaf", { parentId: "mid" });
  const other = goal("other", { parentId: "root", ownerId: "x", createdById: "x" });
  const all = new Map([root, mid, leaf, other].map((g) => [g.id, g]));
  const parentOf = (id: string) => all.get(id);
  assert.equal(isOwnGoal("me", leaf, parentOf), true);
  assert.equal(isOwnGoal("me", other, parentOf), false, "PIC goal cha không tự động sở hữu goal con có người phụ trách");
  assert.equal(isOwnGoal("x", leaf, parentOf), false);
});

test("vòng lặp goal cha / goal mồ côi → không phải của mình", () => {
  const a = goal("a", { parentId: "b" });
  const b = goal("b", { parentId: "a" });
  const all = new Map([a, b].map((g) => [g.id, g]));
  assert.equal(isOwnGoal("me", a, (id) => all.get(id)), false);
  assert.equal(isOwnGoal("me", goal("lonely"), noParent), false);
});

test("lần lên goal cha tối đa GOAL_OWNERSHIP_MAX_DEPTH tầng", () => {
  // Chuỗi g0 (goal xét) → g1 → … → gN; chỉ gN có PIC = me, mọi goal giữa không có ai.
  const chain = (n: number) => {
    const goals = Array.from({ length: n + 1 }, (_, i) => goal(`g${i}`, { parentId: i < n ? `g${i + 1}` : null }));
    goals[n] = { ...goals[n], ownerId: "me" };
    const byId = new Map(goals.map((g) => [g.id, g]));
    return isOwnGoal("me", goals[0], (id) => byId.get(id));
  };
  assert.equal(chain(GOAL_OWNERSHIP_MAX_DEPTH), true, "goal có chủ ở đúng tầng giới hạn vẫn tính");
  assert.equal(chain(GOAL_OWNERSHIP_MAX_DEPTH + 1), false, "quá giới hạn → không phải của mình");
});

test("sửa / xoá: _own chỉ goal của mình, key 'của người khác' là tập lớn hơn", () => {
  assert.equal(canEditGoal(OWN_ONLY, true), true);
  assert.equal(canEditGoal(OWN_ONLY, false), false);
  assert.equal(canEditGoal(OTHERS_ONLY, false), true);
  assert.equal(canEditGoal(OTHERS_ONLY, true), true);
  assert.equal(canEditGoal(NONE, true), false, "PIC không có goals.edit_own → không sửa được");
  assert.equal(canDeleteGoal(OWN_ONLY, true), true);
  assert.equal(canDeleteGoal(OWN_ONLY, false), false);
  assert.equal(canDeleteGoal({ ...NONE, editOwn: true }, true), false, "sửa được ≠ xoá được");
  assert.equal(canDeleteGoal(OTHERS_ONLY, false), true);
});

test("KR: sửa được goal, hoặc edit_own + PIC của KR", () => {
  assert.equal(canEditKeyResult(OWN_ONLY, "me", { ownerId: "me" }, false), true);
  assert.equal(canEditKeyResult(OWN_ONLY, "me", { ownerId: "x" }, false), false);
  assert.equal(canEditKeyResult(OWN_ONLY, "me", { ownerId: "x" }, true), true, "PIC goal sửa mọi KR của goal");
  assert.equal(canEditKeyResult(NONE, "me", { ownerId: "me" }, false), false);
  assert.equal(canEditKeyResult(OWN_ONLY, "me", { ownerId: null }, false), false);
});

test("ghi chú: thêm khi sửa được goal hoặc là PIC của KR; sửa mục của người khác chỉ khi sửa được goal", () => {
  assert.equal(canWriteGoalNotes(OWN_ONLY, false, true), true);
  assert.equal(canWriteGoalNotes(NONE, false, true), false);
  assert.equal(canModifyGoalNote(true, true, false), true);
  assert.equal(canModifyGoalNote(false, true, true), true);
  assert.equal(canModifyGoalNote(false, true, false), false);
  assert.equal(canModifyGoalNote(false, false, true), false, "người viết đã mất quyền thêm → không sửa được nữa");
});

test("update: của người khác cần goals.edit; của mình khi vẫn còn quyền đăng", () => {
  assert.equal(canModifyGoalUpdate(OWN_ONLY, true, false), false);
  assert.equal(canModifyGoalUpdate(OWN_ONLY, true, true), true);
  assert.equal(canModifyGoalUpdate(OWN_ONLY, false, true), false);
  assert.equal(canModifyGoalUpdate(OTHERS_ONLY, false, false), true);
});

test("goalAccessMap: cờ từng goal của cây", () => {
  const map = goalAccessMap("me", OWN_ONLY, [
    goal("mine", { ownerId: "me" }),
    goal("created", { ownerId: "x", createdById: "me" }),
    goal("theirs", { ownerId: "x", createdById: "x" }),
    goal("orphan-child", { parentId: "mine" }),
  ]);
  assert.deepEqual(map.get("mine"), { canEdit: true, canDelete: true });
  assert.deepEqual(map.get("created"), { canEdit: true, canDelete: true });
  assert.deepEqual(map.get("theirs"), { canEdit: false, canDelete: false });
  assert.deepEqual(map.get("orphan-child"), { canEdit: true, canDelete: true });
});
