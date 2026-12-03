// node:test — chạy: node --import tsx --test src/lib/corp-memory/model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  autoSummary,
  buildMemoryTree,
  canDeleteFolder,
  canRenameFolder,
  flattenTree,
  folderPathNames,
  isReadOnlySource,
  MEMORY_ROOT_ID,
  memoryFilePath,
  NO_PRODUCT_FOLDER_ID,
  normalizeFileName,
  normalizeFolderName,
  planAutoFolders,
  searchSnippet,
  type MemoryFolderRow,
} from "@/lib/corp-memory/model";

const folder = (over: Partial<MemoryFolderRow> & { id: string }): MemoryFolderRow => ({
  parentId: MEMORY_ROOT_ID,
  name: over.id,
  kind: "custom",
  productId: null,
  projectId: null,
  sortOrder: 0,
  ...over,
});

const ROOT = folder({ id: MEMORY_ROOT_ID, parentId: null, name: "Công ty", kind: "corp" });

test("planAutoFolders: kho trống → tạo gốc, thư mục sản phẩm, dự án dưới sản phẩm + dự án chưa gắn sản phẩm", () => {
  const plan = planAutoFolders(
    [],
    [{ id: "p1", name: "Arena App" }],
    [
      { id: "j1", name: "Giải mùa đông", productId: "p1" },
      { id: "j2", name: "Dự án lẻ", productId: null },
    ],
  );
  const byId = new Map(plan.create.map((f) => [f.id, f]));
  assert.equal(byId.get(MEMORY_ROOT_ID)?.kind, "corp");
  assert.equal(byId.get(MEMORY_ROOT_ID)?.parentId, null);
  const product = plan.create.find((f) => f.productId === "p1");
  assert.equal(product?.name, "Arena App");
  assert.equal(product?.parentId, MEMORY_ROOT_ID);
  const j1 = plan.create.find((f) => f.projectId === "j1");
  assert.equal(j1?.parentId, product?.id, "dự án nằm dưới thư mục sản phẩm của nó");
  const j2 = plan.create.find((f) => f.projectId === "j2");
  assert.equal(j2?.parentId, NO_PRODUCT_FOLDER_ID);
  assert.equal(byId.get(NO_PRODUCT_FOLDER_ID)?.name, "Dự án chưa gắn sản phẩm");
  assert.deepEqual(plan.update, []);
  // id tự tạo vừa cột VarChar(30)
  for (const f of plan.create) assert.ok(f.id.length <= 30, f.id);
});

test("planAutoFolders: không có dự án lẻ → không tạo thư mục Dự án chưa gắn sản phẩm", () => {
  const plan = planAutoFolders([ROOT], [{ id: "p1", name: "A" }], [{ id: "j1", name: "X", productId: "p1" }]);
  assert.equal(plan.create.some((f) => f.id === NO_PRODUCT_FOLDER_ID), false);
  assert.equal(plan.create.some((f) => f.id === MEMORY_ROOT_ID), false, "gốc đã có thì không tạo lại");
});

test("planAutoFolders: đổi tên sản phẩm / dự án → đổi tên thư mục; dự án đổi sản phẩm → chuyển thư mục cha", () => {
  const existing = [
    ROOT,
    folder({ id: "fp1", name: "Tên cũ", kind: "product", productId: "p1" }),
    folder({ id: "fp2", name: "B", kind: "product", productId: "p2" }),
    folder({ id: "fj1", parentId: "fp1", name: "Dự án cũ", kind: "project", projectId: "j1" }),
  ];
  const plan = planAutoFolders(existing, [{ id: "p1", name: "Tên mới" }, { id: "p2", name: "B" }], [{ id: "j1", name: "Dự án mới", productId: "p2" }]);
  assert.deepEqual(plan.create, []);
  assert.deepEqual(
    [...plan.update].sort((a, b) => a.id.localeCompare(b.id)),
    [
      { id: "fj1", name: "Dự án mới", parentId: "fp2" },
      { id: "fp1", name: "Tên mới", parentId: MEMORY_ROOT_ID },
    ],
  );
});

test("planAutoFolders: không đổi gì → không có việc", () => {
  const existing = [ROOT, folder({ id: "fp1", name: "A", kind: "product", productId: "p1" }), folder({ id: "fj1", parentId: "fp1", name: "X", kind: "project", projectId: "j1" })];
  const plan = planAutoFolders(existing, [{ id: "p1", name: "A" }], [{ id: "j1", name: "X", productId: "p1" }]);
  assert.deepEqual(plan, { create: [], update: [] });
});

test("buildMemoryTree: gốc → thư mục tự tạo trước, sản phẩm theo tên, Dự án chưa gắn sản phẩm cuối; đếm file cả cây con", () => {
  const folders = [
    ROOT,
    folder({ id: NO_PRODUCT_FOLDER_ID, name: "Dự án chưa gắn sản phẩm" }),
    folder({ id: "fpB", name: "Bida", kind: "product", productId: "pB" }),
    folder({ id: "fpA", name: "Arena", kind: "product", productId: "pA" }),
    folder({ id: "c1", name: "Quy trình" }),
    folder({ id: "fj1", parentId: "fpA", name: "Giải", kind: "project", projectId: "j1" }),
    folder({ id: "h1", parentId: "fj1", name: "Họp" }),
  ];
  const counts = new Map([
    [MEMORY_ROOT_ID, 1],
    ["fj1", 2],
    ["h1", 3],
    ["c1", 1],
  ]);
  const tree = buildMemoryTree(folders, counts);
  assert.equal(tree.length, 1);
  const root = tree[0];
  assert.deepEqual(
    root.children.map((c) => c.name),
    ["Quy trình", "Arena", "Bida", "Dự án chưa gắn sản phẩm"],
  );
  assert.equal(root.totalCount, 7);
  const arena = root.children[1];
  assert.equal(arena.totalCount, 5);
  assert.equal(arena.children[0].fileCount, 2);
  assert.equal(arena.children[0].children[0].depth, 3);
});

test("buildMemoryTree: ẩn dự án người xem không đọc được (kèm cây con)", () => {
  const folders = [
    ROOT,
    folder({ id: "fpA", name: "Arena", kind: "product", productId: "pA" }),
    folder({ id: "fj1", parentId: "fpA", name: "Giải", kind: "project", projectId: "j1" }),
    folder({ id: "h1", parentId: "fj1", name: "Họp" }),
  ];
  const tree = buildMemoryTree(folders, new Map([["h1", 4]]), { hiddenFolderIds: new Set(["fj1"]) });
  assert.equal(tree[0].children[0].children.length, 0);
  assert.equal(tree[0].totalCount, 0);
  assert.deepEqual(
    flattenTree(tree).map((n) => n.id),
    [MEMORY_ROOT_ID, "fpA"],
  );
});

test("quyền thư mục: gốc / sản phẩm / dự án / thư mục cố định không đổi tên, không xoá; thư mục mồ côi xoá được", () => {
  assert.equal(canDeleteFolder(ROOT), false);
  assert.equal(canDeleteFolder(folder({ id: "x", kind: "product", productId: "p" })), false);
  assert.equal(canDeleteFolder(folder({ id: "x", kind: "project", projectId: "j" })), false);
  assert.equal(canDeleteFolder(folder({ id: NO_PRODUCT_FOLDER_ID })), false);
  assert.equal(canDeleteFolder(folder({ id: "x" })), true);
  assert.equal(canDeleteFolder(folder({ id: "x", kind: "project", projectId: null })), true);
  assert.equal(canRenameFolder(folder({ id: "x", kind: "product", productId: "p" })), false);
  assert.equal(canRenameFolder(folder({ id: "x" })), true);
});

test("đường dẫn: tên thư mục từ gốc + tên file", () => {
  const folders = [ROOT, folder({ id: "fpA", name: "Arena", kind: "product", productId: "pA" }), folder({ id: "fj1", parentId: "fpA", name: "Giải", kind: "project", projectId: "j1" })];
  const byId = new Map(folders.map((f) => [f.id, f]));
  assert.deepEqual(folderPathNames(byId, "fj1"), ["Công ty", "Arena", "Giải"]);
  assert.equal(memoryFilePath(folderPathNames(byId, "fj1"), "Check-in.md"), "Công ty/Arena/Giải/Check-in.md");
  // vòng lặp hỏng dữ liệu không treo
  const loop = new Map([["a", folder({ id: "a", parentId: "b" })], ["b", folder({ id: "b", parentId: "a" })]]);
  assert.ok(folderPathNames(loop, "a").length <= 2);
});

test("normalizeFileName: thêm .md, bỏ dấu /, rỗng → null", () => {
  assert.equal(normalizeFileName("  Tổng quan "), "Tổng quan.md");
  assert.equal(normalizeFileName("Ghi chú.MD"), "Ghi chú.MD");
  assert.equal(normalizeFileName("a/b\\c"), "a-b-c.md");
  assert.equal(normalizeFileName("   "), null);
  assert.equal(normalizeFileName(".md"), null);
  assert.ok((normalizeFileName("x".repeat(500)) ?? "").length <= 200);
});

test("normalizeFolderName", () => {
  assert.equal(normalizeFolderName("  Quy   trình "), "Quy trình");
  assert.equal(normalizeFolderName("a/b"), "a-b");
  assert.equal(normalizeFolderName(""), null);
});

test("autoSummary: đoạn đầu tiên không phải tiêu đề, bỏ ký hiệu markdown, cắt ≤ 200", () => {
  assert.equal(autoSummary("# Tổng quan\n\nArena là **nền tảng** quản lý [giải](https://x.vn) bida.\nDòng 2.\n\nĐoạn 2"), "Arena là nền tảng quản lý giải bida. Dòng 2.");
  assert.equal(autoSummary("# Chỉ có tiêu đề"), "Chỉ có tiêu đề");
  assert.equal(autoSummary(""), "");
  assert.equal(autoSummary("```\ncode\n```\n- mục 1\n- mục 2"), "mục 1 mục 2");
  const long = autoSummary("chữ ".repeat(200));
  assert.ok(long.length <= 200);
  assert.ok(long.endsWith("…"));
});

test("isReadOnlySource: file tự nạp chỉ đọc; tay / tải lên / agent sửa được", () => {
  for (const s of ["meeting", "checkin", "learning", "plan", "situation"]) assert.equal(isReadOnlySource(s), true, s);
  for (const s of ["manual", "upload", "agent"]) assert.equal(isReadOnlySource(s), false, s);
});

test("searchSnippet: đoạn quanh chữ khớp (không phân biệt hoa thường)", () => {
  const text = `${"a ".repeat(100)}Giải MÙA ĐÔNG bắt đầu${" b".repeat(100)}`;
  const s = searchSnippet(text, "mùa đông");
  assert.ok(s?.includes("MÙA ĐÔNG"));
  assert.ok((s ?? "").length < 200);
  assert.equal(searchSnippet("không có", "xyz"), null);
});
