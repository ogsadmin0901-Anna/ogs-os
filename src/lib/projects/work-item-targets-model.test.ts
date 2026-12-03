import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PICK_EPIC_FIRST,
  PICK_PROJECT_FIRST,
  PROJECT_HAS_NO_TARGETS,
  epicAfterProjectChange,
  epicsForProject,
  placeProjectFields,
  projectFieldKind,
  projectOfEpic,
  targetFieldState,
  targetOptionLabel,
  toggleId,
  uniqueIds,
  unknownTargetIds,
  type ProjectFieldOption,
} from "./work-item-targets-model";

const projects: ProjectFieldOption[] = [
  { id: "P", name: "Dự án P", targets: [{ id: "T1", name: "Người đăng ký", unit: "người" }], epicIds: ["E1", "E2"] },
  { id: "Q", name: "Dự án Q", targets: [], epicIds: ["E3"] },
];
const epics = [{ id: "E1" }, { id: "E2" }, { id: "E3" }, { id: "E4" }];

test("projectFieldKind: Epic, Story / Task có ô; Bug, Deal, việc con, chưa có loại thì không", () => {
  assert.equal(projectFieldKind("Epic"), "epic");
  assert.equal(projectFieldKind("Story"), "story");
  assert.equal(projectFieldKind("Task"), "story");
  assert.equal(projectFieldKind("Bug"), null);
  assert.equal(projectFieldKind("Production Bug"), null);
  assert.equal(projectFieldKind("Deal"), null);
  assert.equal(projectFieldKind("Subtask"), null);
  assert.equal(projectFieldKind(null), null);
  assert.equal(projectFieldKind("  "), null);
});

test("unknownTargetIds: trả id không thuộc dự án, rỗng khi đều hợp lệ", () => {
  assert.deepEqual(unknownTargetIds(["T1", "T2"], ["T1", "X", "T2", "Y"]), ["X", "Y"]);
  assert.deepEqual(unknownTargetIds(["T1"], []), []);
  assert.deepEqual(unknownTargetIds([], ["T1"]), ["T1"]);
});

test("uniqueIds: bỏ trùng, giữ thứ tự", () => {
  assert.deepEqual(uniqueIds(["b", "a", "b"]), ["b", "a"]);
});

test("projectOfEpic: tìm dự án chứa Epic, không có / chưa chọn → null", () => {
  assert.equal(projectOfEpic(projects, "E3"), "Q");
  assert.equal(projectOfEpic(projects, "E4"), null);
  assert.equal(projectOfEpic(projects, ""), null);
});

test("epicsForProject: Không thuộc dự án → Epic chưa vào dự án nào; chọn dự án → chỉ Epic của dự án đó", () => {
  assert.deepEqual(epicsForProject(epics, projects, "").map((e) => e.id), ["E4"]);
  // Space chưa có dự án nào → đủ mọi Epic như trước
  assert.deepEqual(epicsForProject(epics, [], "").map((e) => e.id), ["E1", "E2", "E3", "E4"]);
  assert.deepEqual(epicsForProject(epics, projects, "P").map((e) => e.id), ["E1", "E2"]);
  assert.deepEqual(epicsForProject(epics, projects, "không-có"), []);
});

test("epicAfterProjectChange: Epic không thuộc dự án mới bị xoá trống; cùng dự án thì giữ", () => {
  assert.equal(epicAfterProjectChange(projects, "E1", "Q"), "");
  assert.equal(epicAfterProjectChange(projects, "E1", "P"), "E1");
  assert.equal(epicAfterProjectChange(projects, "E4", "P"), "");
  assert.equal(epicAfterProjectChange(projects, "E1", ""), "");
  assert.equal(epicAfterProjectChange(projects, "E4", ""), "E4");
  assert.equal(epicAfterProjectChange(projects, "", "P"), "");
});

test("targetFieldState: khoá + chữ hướng dẫn theo từng trường hợp", () => {
  assert.deepEqual(targetFieldState({ kind: "epic", projectId: "", targetCount: 2 }), { locked: true, hint: PICK_PROJECT_FIRST });
  assert.deepEqual(targetFieldState({ kind: "epic", projectId: "Q", targetCount: 0 }), { locked: true, hint: PROJECT_HAS_NO_TARGETS });
  assert.deepEqual(targetFieldState({ kind: "epic", projectId: "P", targetCount: 1 }), { locked: false, hint: null });
  // Story: chọn dự án nhưng Epic chưa chọn / Epic thuộc dự án khác → khoá
  assert.deepEqual(targetFieldState({ kind: "story", projectId: "P", epicProjectId: null, targetCount: 1 }), { locked: true, hint: PICK_EPIC_FIRST });
  assert.deepEqual(targetFieldState({ kind: "story", projectId: "P", epicProjectId: "Q", targetCount: 1 }), { locked: true, hint: PICK_EPIC_FIRST });
  assert.deepEqual(targetFieldState({ kind: "story", projectId: "P", epicProjectId: "P", targetCount: 1 }), { locked: false, hint: null });
  assert.deepEqual(targetFieldState({ kind: "story", projectId: "", epicProjectId: null, targetCount: 0 }), { locked: true, hint: PICK_PROJECT_FIRST });
});

test("targetOptionLabel: có đơn vị thì kèm trong ngoặc", () => {
  assert.equal(targetOptionLabel({ name: "Người đăng ký", unit: "người" }), "Người đăng ký (người)");
  assert.equal(targetOptionLabel({ name: "Tỉ lệ", unit: " " }), "Tỉ lệ");
});

test("toggleId: bật / tắt 1 id", () => {
  assert.deepEqual(toggleId(["a"], "b"), ["a", "b"]);
  assert.deepEqual(toggleId(["a", "b"], "a"), ["b"]);
});

test("placeProjectFields: Story — Dự án trước Epic, Chỉ tiêu sau Epic", () => {
  const keys = (fs: { fieldKey: string }[]) => fs.map((f) => f.fieldKey);
  const make = (fieldKey: string) => ({ fieldKey });
  const fields = ["sys:status", "sys:assignee", "sys:epic", "sys:itemProduct"].map(make);
  assert.deepEqual(keys(placeProjectFields(fields, "story", make)), ["sys:status", "sys:assignee", "sys:project", "sys:epic", "sys:projectTargets", "sys:itemProduct"]);
  // Bố cục ẩn ô Epic → sau Product
  assert.deepEqual(keys(placeProjectFields(["sys:status", "sys:itemProduct", "sys:deadline"].map(make), "story", make)),
    ["sys:status", "sys:itemProduct", "sys:project", "sys:projectTargets", "sys:deadline"]);
  // Không có ô neo nào → cuối danh sách
  assert.deepEqual(keys(placeProjectFields([make("sys:deadline")], "story", make)), ["sys:deadline", "sys:project", "sys:projectTargets"]);
});

test("placeProjectFields: Epic — ngay sau Goal; không có Goal thì sau Assignee; không chèn 2 lần", () => {
  const keys = (fs: { fieldKey: string }[]) => fs.map((f) => f.fieldKey);
  const make = (fieldKey: string) => ({ fieldKey });
  assert.deepEqual(keys(placeProjectFields(["sys:status", "sys:goal", "sys:deadline"].map(make), "epic", make)),
    ["sys:status", "sys:goal", "sys:project", "sys:projectTargets", "sys:deadline"]);
  assert.deepEqual(keys(placeProjectFields(["sys:assignee", "sys:deadline"].map(make), "epic", make)),
    ["sys:assignee", "sys:project", "sys:projectTargets", "sys:deadline"]);
  const once = placeProjectFields(["sys:goal"].map(make), "epic", make);
  assert.deepEqual(keys(placeProjectFields(once, "epic", make)), ["sys:goal", "sys:project", "sys:projectTargets"]);
});
