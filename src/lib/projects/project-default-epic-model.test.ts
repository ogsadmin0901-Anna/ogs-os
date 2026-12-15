import { test } from "node:test";
import assert from "node:assert/strict";
import { chooseProjectDefaultEpic, defaultEpicTitle, sameGroupTitle } from "./project-default-epic-model";

test("OGS-163 sameGroupTitle: bỏ khoảng trắng thừa, không phân biệt hoa thường", () => {
  assert.equal(sameGroupTitle("  Facial Bar – Media  Performance ", "facial bar – media performance"), true);
  assert.equal(sameGroupTitle("Facial Bar", "Facial Bar 2"), false);
});

test("OGS-163 defaultEpicTitle: tên dự án đã gọn khoảng trắng", () => {
  assert.equal(defaultEpicTitle("  Facial Bar –  Media Performance "), "Facial Bar – Media Performance");
});

test("OGS-163 chooseProjectDefaultEpic: dự án chưa có nhóm → tạo Epic chung", () => {
  assert.deepEqual(chooseProjectDefaultEpic([], "Facial Bar", 30), { kind: "create" });
});

test("OGS-163 chooseProjectDefaultEpic: đã có Epic chung → dùng lại, không tạo thêm", () => {
  const groups = [
    { id: "e1", title: "Thiết kế" },
    { id: "e2", title: "facial bar" },
    { id: "e3", title: "Facial Bar" },
  ];
  assert.deepEqual(chooseProjectDefaultEpic(groups, "Facial Bar", 30), { kind: "existing", epicId: "e2" });
});

test("OGS-163 chooseProjectDefaultEpic: có nhóm khác nhưng chưa có Epic chung → vẫn tạo Epic chung", () => {
  assert.deepEqual(chooseProjectDefaultEpic([{ id: "e1", title: "Thiết kế" }], "Facial Bar", 30), { kind: "create" });
});

test("OGS-163 chooseProjectDefaultEpic: đủ số nhóm tối đa → nhóm đầu tiên", () => {
  const groups = [
    { id: "e1", title: "A" },
    { id: "e2", title: "B" },
  ];
  assert.deepEqual(chooseProjectDefaultEpic(groups, "Facial Bar", 2), { kind: "existing", epicId: "e1" });
});
