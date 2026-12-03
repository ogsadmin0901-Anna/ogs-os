// node:test — chạy: npx tsx --test src/lib/corp-memory/project-scope.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMemoryTree, MEMORY_ROOT_ID, type MemoryFolderRow } from "@/lib/corp-memory/model";
import { projectMemorySubtree, subtreeFolderIds } from "@/lib/corp-memory/project-scope";

const folder = (over: Partial<MemoryFolderRow> & { id: string }): MemoryFolderRow => ({
  parentId: MEMORY_ROOT_ID,
  name: over.id,
  kind: "custom",
  productId: null,
  projectId: null,
  sortOrder: 0,
  ...over,
});

const FOLDERS: MemoryFolderRow[] = [
  folder({ id: MEMORY_ROOT_ID, parentId: null, name: "Công ty", kind: "corp" }),
  folder({ id: "mpd-p1", name: "Arena App", kind: "product", productId: "p1" }),
  folder({ id: "mpj-j1", parentId: "mpd-p1", name: "Giải mùa đông", kind: "project", projectId: "j1" }),
  folder({ id: "hop", parentId: "mpj-j1", name: "Họp" }),
  folder({ id: "hop-cu", parentId: "hop", name: "Cũ" }),
  folder({ id: "luu", parentId: "mpj-j1", name: "Lưu trữ" }),
  folder({ id: "mpj-j2", parentId: "mpd-p1", name: "Dự án khác", kind: "project", projectId: "j2" }),
];

const COUNTS = new Map([
  ["mpj-j1", 2],
  ["hop", 3],
  ["hop-cu", 1],
  ["luu", 1],
  ["mpj-j2", 5],
]);

test("projectMemorySubtree: tìm thư mục dự án theo projectId, đếm file cả cây con, cấp tính lại từ 0", () => {
  const node = projectMemorySubtree(buildMemoryTree(FOLDERS, COUNTS), "j1");
  assert.ok(node);
  assert.equal(node.id, "mpj-j1");
  assert.equal(node.totalCount, 7);
  assert.equal(node.depth, 0);
  assert.deepEqual(
    node.children.map((c) => [c.name, c.depth]),
    [
      ["Họp", 1],
      ["Lưu trữ", 1],
    ],
  );
  assert.equal(node.children[0].children[0].depth, 2);
});

test("projectMemorySubtree: tìm theo projectId chứ không theo id thư mục (id chỉ dùng lúc tạo)", () => {
  const renamed = FOLDERS.map((f) => (f.id === "mpj-j1" ? { ...f, id: "cuid-folder" } : f.parentId === "mpj-j1" ? { ...f, parentId: "cuid-folder" } : f));
  const node = projectMemorySubtree(buildMemoryTree(renamed, new Map()), "j1");
  assert.equal(node?.id, "cuid-folder");
  assert.equal(node?.children.length, 2);
});

test("projectMemorySubtree: thư mục bị ẩn với người xem / dự án không có → null", () => {
  const hidden = buildMemoryTree(FOLDERS, COUNTS, { hiddenFolderIds: new Set(["mpj-j1"]) });
  assert.equal(projectMemorySubtree(hidden, "j1"), null);
  assert.equal(projectMemorySubtree(buildMemoryTree(FOLDERS, COUNTS), "khong-co"), null);
  assert.equal(projectMemorySubtree([], "j1"), null);
});

test("projectMemorySubtree: thư mục thường trùng projectId nhưng không phải loại dự án → bỏ qua", () => {
  const odd = [...FOLDERS.filter((f) => f.id !== "mpj-j1" && f.parentId !== "mpj-j1"), folder({ id: "x", name: "Lạ", projectId: "j1" })];
  assert.equal(projectMemorySubtree(buildMemoryTree(odd, new Map()), "j1"), null);
});

test("projectMemorySubtree: không sửa cây gốc", () => {
  const tree = buildMemoryTree(FOLDERS, COUNTS);
  const before = JSON.stringify(tree);
  projectMemorySubtree(tree, "j1");
  assert.equal(JSON.stringify(tree), before);
});

test("subtreeFolderIds: thư mục + mọi thư mục con", () => {
  const node = projectMemorySubtree(buildMemoryTree(FOLDERS, COUNTS), "j1");
  assert.ok(node);
  assert.deepEqual(new Set(subtreeFolderIds(node)), new Set(["mpj-j1", "hop", "hop-cu", "luu"]));
});
