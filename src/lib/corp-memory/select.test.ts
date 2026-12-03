// node:test — chạy: node --import tsx --test src/lib/corp-memory/select.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { BY_SPACE_FOLDER_ID, MEMORY_ROOT_ID, NO_PROJECT_FOLDER_ID, spaceFolderId, type MemoryFolderRow } from "@/lib/corp-memory/model";
import { buildMemoryIndex, collectLevelFolders, levelOrder, MEMORY_LEVELS, selectAgentFiles, TRUNCATED_MARK, type CandidateFile } from "@/lib/corp-memory/select";

const f = (over: Partial<MemoryFolderRow> & { id: string }): MemoryFolderRow => ({
  parentId: MEMORY_ROOT_ID,
  name: over.id,
  kind: "custom",
  productId: null,
  projectId: null,
  sortOrder: 0,
  ...over,
});

const FOLDERS: MemoryFolderRow[] = [
  f({ id: MEMORY_ROOT_ID, parentId: null, name: "Công ty", kind: "corp" }),
  f({ id: "rootCustom", name: "Quy trình" }),
  f({ id: NO_PROJECT_FOLDER_ID, name: "Chưa gắn dự án" }),
  f({ id: "fpA", kind: "product", productId: "pA" }),
  f({ id: "fpA-doc", parentId: "fpA", name: "Tài liệu" }),
  f({ id: "fj1", parentId: "fpA", kind: "project", projectId: "j1" }),
  f({ id: "fj1-hop", parentId: "fj1", name: "Họp" }),
  f({ id: "fj1-arch", parentId: "fj1", name: "Lưu trữ" }),
  f({ id: "fj2", parentId: "fpA", kind: "project", projectId: "j2" }),
  f({ id: BY_SPACE_FOLDER_ID, name: "Theo space" }),
  f({ id: spaceFolderId("sA"), parentId: BY_SPACE_FOLDER_ID, name: "EXC Execution" }),
  f({ id: "sA-hop", parentId: spaceFolderId("sA"), name: "Họp" }),
  f({ id: "sA-arch", parentId: spaceFolderId("sA"), name: "Lưu trữ" }),
  f({ id: "sA-private", parentId: spaceFolderId("sA"), name: "Riêng" }),
];

const NO_TARGET = { projectFolderId: null, spaceFolderId: null, productFolderId: null };

test("collectLevelFolders: dự án = cả cây con; sản phẩm = thư mục + thư mục con tự tạo (không gồm dự án khác); công ty = chỉ gốc", () => {
  const r = collectLevelFolders(FOLDERS, { ...NO_TARGET, projectFolderId: "fj1", productFolderId: "fpA" });
  assert.deepEqual([...r.levels.project].sort(), ["fj1", "fj1-arch", "fj1-hop"]);
  assert.deepEqual(r.levels.space, []);
  assert.deepEqual([...r.levels.product].sort(), ["fpA", "fpA-doc"]);
  assert.deepEqual(r.levels.corp, [MEMORY_ROOT_ID]);
  assert.deepEqual(r.archivedFolderIds, ["fj1-arch"]);
});

test("collectLevelFolders: việc không dự án, không sản phẩm → chỉ gốc công ty (thư mục cũ Chưa gắn dự án KHÔNG nạp)", () => {
  const r = collectLevelFolders(FOLDERS, NO_TARGET);
  assert.deepEqual(r.levels.project, []);
  assert.deepEqual(r.levels.space, []);
  assert.deepEqual(r.levels.product, []);
  assert.deepEqual(r.levels.corp, [MEMORY_ROOT_ID]);
  assert.ok(!Object.values(r.levels).flat().includes(NO_PROJECT_FOLDER_ID));
});

test("collectLevelFolders: tầng space = cây con thư mục space của việc (Lưu trữ đánh dấu); thư mục ẩn bị bỏ cả cây con", () => {
  const r = collectLevelFolders(FOLDERS, { ...NO_TARGET, spaceFolderId: spaceFolderId("sA") }, new Set(["sA-private"]));
  assert.deepEqual([...r.levels.space].sort(), ["sA-arch", "sA-hop", spaceFolderId("sA")].sort());
  assert.deepEqual(r.archivedFolderIds, ["sA-arch"]);
});

test("collectLevelFolders: thư mục đích bị ẩn (dự án / space người gọi không đọc được) → tầng đó rỗng", () => {
  const r = collectLevelFolders(FOLDERS, { projectFolderId: "fj1", spaceFolderId: spaceFolderId("sA"), productFolderId: null }, new Set(["fj1", spaceFolderId("sA")]));
  assert.deepEqual(r.levels.project, []);
  assert.deepEqual(r.levels.space, []);
});

const file = (path: string, level: CandidateFile["level"], size: number, updated: string, archived = false): CandidateFile => ({
  path,
  name: path.split("/").pop() as string,
  summary: `tóm tắt ${path}`,
  contentMd: "x".repeat(size),
  updatedAt: new Date(updated),
  level,
  archived,
});

test("selectAgentFiles: ưu tiên dự án → space → sản phẩm → công ty, trong tầng file mới sửa trước; bỏ file lưu trữ", () => {
  const r = selectAgentFiles([
    file("C/a.md", "corp", 10, "2026-11-18"),
    file("C/S/EXC/s.md", "space", 10, "2026-11-02"),
    file("C/P/b.md", "product", 10, "2026-11-10"),
    file("C/P/J/old.md", "project", 10, "2026-11-01"),
    file("C/P/J/new.md", "project", 10, "2026-11-17"),
    file("C/P/J/Lưu trữ/x.md", "project", 10, "2026-11-18", true),
  ]);
  assert.deepEqual(r.files.map((x) => x.path), ["C/P/J/new.md", "C/P/J/old.md", "C/S/EXC/s.md", "C/P/b.md", "C/a.md"]);
  assert.equal(r.truncated, false);
  assert.deepEqual(r.omitted, []);
  assert.equal(r.files[0].updatedAt, "2026-11-17T00:00:00.000Z");
});

test("selectAgentFiles: vượt ngân sách → cắt file đang dở có đánh dấu, file sau bỏ (liệt kê omitted)", () => {
  const r = selectAgentFiles(
    [file("J/a.md", "project", 600, "2026-11-18"), file("P/b.md", "product", 900, "2026-11-18"), file("C/c.md", "corp", 50, "2026-11-18")],
    1000,
    200,
  );
  assert.equal(r.files.length, 2);
  assert.equal(r.files[0].truncated, false);
  assert.equal(r.files[1].truncated, true);
  assert.ok(r.files[1].contentMd.endsWith(TRUNCATED_MARK));
  const total = r.files.reduce((s, x) => s + x.contentMd.length, 0);
  assert.ok(total <= 1000, `tổng ${total}`);
  assert.deepEqual(r.omitted, ["C/c.md"]);
  assert.equal(r.truncated, true);
});

test("selectAgentFiles: phần còn lại quá ít → không cắt mẩu vụn, bỏ hẳn", () => {
  const r = selectAgentFiles([file("J/a.md", "project", 950, "2026-11-18"), file("P/b.md", "product", 500, "2026-11-18")], 1000, 200);
  assert.deepEqual(r.files.map((x) => x.path), ["J/a.md"]);
  assert.deepEqual(r.omitted, ["P/b.md"]);
});

test("buildMemoryIndex: mọi file 3 tầng (cả lưu trữ), cùng thứ tự ưu tiên, không có nội dung", () => {
  const idx = buildMemoryIndex([
    file("C/a.md", "corp", 10, "2026-11-18"),
    file("J/Lưu trữ/x.md", "project", 10, "2026-11-01", true),
    file("J/n.md", "project", 10, "2026-11-17"),
  ]);
  assert.deepEqual(idx.map((x) => x.path), ["J/n.md", "J/Lưu trữ/x.md", "C/a.md"]);
  assert.deepEqual(Object.keys(idx[0]).sort(), ["archived", "level", "path", "summary", "updatedAt"]);
});

test("levelOrder: việc thuộc dự án như cũ; không dự án → sản phẩm là tầng gần nhất, rồi space, rồi công ty", () => {
  assert.deepEqual(levelOrder(true), MEMORY_LEVELS);
  const order = levelOrder(false);
  assert.deepEqual(order.slice(0, 2), ["product", "space"]);
  assert.equal(order.at(-1), "corp");
  const candidates = [file("S/s.md", "space", 10, "2026-11-20"), file("P/p.md", "product", 10, "2026-11-01"), file("C/c.md", "corp", 10, "2026-11-21")];
  assert.deepEqual(selectAgentFiles(candidates, 1000, 200, order).files.map((x) => x.path), ["P/p.md", "S/s.md", "C/c.md"]);
  assert.deepEqual(buildMemoryIndex(candidates, order).map((x) => x.path), ["P/p.md", "S/s.md", "C/c.md"]);
  // Mặc định giữ thứ tự cũ (space trước sản phẩm).
  assert.deepEqual(selectAgentFiles(candidates).files.map((x) => x.path), ["S/s.md", "P/p.md", "C/c.md"]);
});
