// node:test — chạy: node --import tsx --test src/lib/corp-memory/visibility.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BY_SPACE_FOLDER_ID,
  CORP_MEETINGS_FOLDER_ID,
  canDeleteFolder,
  canRenameFolder,
  MEMORY_ROOT_ID,
  NO_PROJECT_FOLDER_ID,
  buildMemoryTree,
  flattenTree,
  isProductSpaceFolderId,
  isSpaceScopedFolderId,
  productBySpaceFolderId,
  productSpaceFolderId,
  spaceFolderId,
  spaceFolderName,
  type MemoryFolderRow,
} from "@/lib/corp-memory/model";
import { collectLevelFolders } from "@/lib/corp-memory/select";
import { hiddenMemoryFolderIds, productSpaceFolderMap, routeMemoryTarget, routeNoteTarget, spaceFolderMap, type MemoryAccess } from "@/lib/corp-memory/visibility";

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
  f({ id: MEMORY_ROOT_ID, parentId: null, kind: "corp" }),
  f({ id: NO_PROJECT_FOLDER_ID }),
  f({ id: CORP_MEETINGS_FOLDER_ID }),
  f({ id: BY_SPACE_FOLDER_ID }),
  f({ id: spaceFolderId("sA"), parentId: BY_SPACE_FOLDER_ID }),
  f({ id: spaceFolderId("sB"), parentId: BY_SPACE_FOLDER_ID }),
  f({ id: spaceFolderId("sGone"), parentId: BY_SPACE_FOLDER_ID }),
  f({ id: "fpA", kind: "product", productId: "pA" }),
  f({ id: "fj1", parentId: "fpA", kind: "project", projectId: "j1" }),
  f({ id: "fj2", parentId: "fpA", kind: "project", projectId: "j2" }),
  f({ id: "fjX", parentId: "fpA", kind: "project", projectId: "jUnknown" }),
];

const access = (over: Partial<MemoryAccess>): MemoryAccess => ({
  isAdmin: false,
  readableSpaceIds: new Set<string>(),
  projectSpaces: new Map([
    ["j1", "sA"],
    ["j2", "sB"],
  ]),
  spaceFolders: spaceFolderMap(["sA", "sB"]),
  ...over,
});

test("spaceFolderId: id cố định theo space, ≤ 30 ký tự; tên = <KEY> <tên space>", () => {
  assert.equal(spaceFolderId("sA"), spaceFolderId("sA"));
  assert.notEqual(spaceFolderId("sA"), spaceFolderId("sB"));
  assert.ok(spaceFolderId("x".repeat(30)).length <= 30);
  assert.equal(spaceFolderName({ key: "EXC", name: "  Execution  " }), "EXC Execution");
  assert.equal(spaceFolderMap(["sA"]).get(spaceFolderId("sA")), "sA");
});

test("thư mục Theo space + thư mục từng space: không đổi tên, không xoá", () => {
  for (const id of [BY_SPACE_FOLDER_ID, spaceFolderId("sA")]) {
    assert.equal(canRenameFolder(f({ id })), false, id);
    assert.equal(canDeleteFolder(f({ id })), false, id);
  }
});

test("hiddenMemoryFolderIds: người đọc space A → thấy thư mục space A + dự án của A; ẩn space B, dự án B, space đã xoá, dự án lạ, thư mục cũ", () => {
  const hidden = hiddenMemoryFolderIds(FOLDERS, access({ readableSpaceIds: new Set(["sA"]) }));
  assert.deepEqual(
    [...hidden].sort(),
    [CORP_MEETINGS_FOLDER_ID, NO_PROJECT_FOLDER_ID, "fj2", "fjX", spaceFolderId("sB"), spaceFolderId("sGone")].sort(),
  );
});

test("hiddenMemoryFolderIds: không đọc space nào → chỉ thấy thư mục chung (gốc, Theo space rỗng, sản phẩm)", () => {
  const hidden = hiddenMemoryFolderIds(FOLDERS, access({}));
  for (const id of [spaceFolderId("sA"), spaceFolderId("sB"), "fj1", "fj2", NO_PROJECT_FOLDER_ID, CORP_MEETINGS_FOLDER_ID]) assert.ok(hidden.has(id), id);
  for (const id of [MEMORY_ROOT_ID, BY_SPACE_FOLDER_ID, "fpA"]) assert.equal(hidden.has(id), false, id);
});

test("hiddenMemoryFolderIds: ADMIN hệ thống thấy hết (kể cả thư mục cũ Chưa gắn dự án / Họp công ty)", () => {
  assert.equal(hiddenMemoryFolderIds(FOLDERS, access({ isAdmin: true, readableSpaceIds: "ALL" })).size, 0);
});

test("hiddenMemoryFolderIds: readable = ALL nhưng không phải ADMIN → space / dự án thấy hết, thư mục cũ vẫn ẩn", () => {
  const hidden = hiddenMemoryFolderIds(FOLDERS, access({ readableSpaceIds: "ALL" }));
  assert.deepEqual([...hidden].sort(), [CORP_MEETINGS_FOLDER_ID, NO_PROJECT_FOLDER_ID, "fjX", spaceFolderId("sGone")].sort());
});

test("routeMemoryTarget: dự án → space → không có chỗ (không bao giờ về sản phẩm / công ty)", () => {
  assert.deepEqual(routeMemoryTarget({ projectId: "j1", spaceId: "sA" }), { level: "project", id: "j1" });
  assert.deepEqual(routeMemoryTarget({ projectId: null, spaceId: "sA" }), { level: "space", id: "sA" });
  assert.equal(routeMemoryTarget({ projectId: null, spaceId: null }), null);
});

test("thư mục dự án mồ côi (dự án đã xoá, projectId trống) → chỉ admin thấy", () => {
  const orphan = { id: "f-orphan", parentId: null, name: "Dự án cũ", kind: "project", productId: null, projectId: null } as unknown as Parameters<typeof hiddenMemoryFolderIds>[0][number];
  const member = { isAdmin: false, readableSpaceIds: new Set(["s1"]), projectSpaces: new Map(), spaceFolders: new Map() } as unknown as Parameters<typeof hiddenMemoryFolderIds>[1];
  assert.equal(hiddenMemoryFolderIds([orphan], member).has("f-orphan"), true);
  assert.equal(hiddenMemoryFolderIds([orphan], { ...member, isAdmin: true }).has("f-orphan"), false);
});

test("routeNoteTarget: dự án → thư mục space dưới sản phẩm → space → không có chỗ (không bao giờ sản phẩm trần / công ty)", () => {
  assert.deepEqual(routeNoteTarget({ projectId: "j1", productId: "p1", spaceId: "sA" }), { level: "project", id: "j1" });
  assert.deepEqual(routeNoteTarget({ projectId: null, productId: "p1", spaceId: "sA" }), { level: "product-space", productId: "p1", spaceId: "sA" });
  assert.deepEqual(routeNoteTarget({ projectId: null, productId: null, spaceId: "sA" }), { level: "space", id: "sA" });
  // Sản phẩm mà việc không có space → không có thư mục giới hạn được → không ghi.
  assert.equal(routeNoteTarget({ projectId: null, productId: "p1", spaceId: null }), null);
  assert.equal(routeNoteTarget({ projectId: null, productId: null, spaceId: null }), null);
  // Biên bản họp giữ luật cũ: không bao giờ về sản phẩm.
  assert.deepEqual(routeMemoryTarget({ projectId: null, spaceId: "sA" }), { level: "space", id: "sA" });
});

test("productSpaceFolderId: cố định theo (sản phẩm, space), ≤ 30 ký tự, khác nhau theo từng cặp; không đổi tên / xoá", () => {
  const id = productSpaceFolderId("c".repeat(24), "d".repeat(24));
  assert.equal(id, productSpaceFolderId("c".repeat(24), "d".repeat(24)));
  assert.ok(id.length <= 30 && isSpaceScopedFolderId(id) && isProductSpaceFolderId(id));
  assert.notEqual(productSpaceFolderId("pA", "sA"), productSpaceFolderId("pA", "sB"));
  assert.notEqual(productSpaceFolderId("pA", "sA"), productSpaceFolderId("pB", "sA"));
  assert.notEqual(productSpaceFolderId("pA", "sA"), productSpaceFolderId("sA", "pA"));
  assert.ok(productBySpaceFolderId("c".repeat(30)).length <= 30);
  for (const fid of [id, productBySpaceFolderId("pA")]) {
    const row = f({ id: fid });
    assert.equal(canRenameFolder(row), false);
    assert.equal(canDeleteFolder(row), false);
  }
  assert.equal(productSpaceFolderMap(["pA"], ["sA", "sB"]).get(productSpaceFolderId("pA", "sB")), "sB");
});

// Ghi chú của việc ở space riêng sA (không dự án, sản phẩm pA) → "pA/Theo space/sA": người / bot không đọc được sA không thấy ở đâu cả.
const PS_A = productSpaceFolderId("pA", "sA");
const PS_GONE = productSpaceFolderId("pA", "sGone");
const PRODUCT_FOLDERS: MemoryFolderRow[] = [
  ...FOLDERS,
  f({ id: productBySpaceFolderId("pA"), parentId: "fpA", name: "Theo space" }),
  f({ id: PS_A, parentId: productBySpaceFolderId("pA"), name: "A Space A" }),
  f({ id: "psAchild", parentId: PS_A, name: "Lưu trữ" }),
  f({ id: PS_GONE, parentId: productBySpaceFolderId("pA") }),
];
const productAccess = (readable: string[], isAdmin = false): MemoryAccess =>
  access({
    isAdmin,
    readableSpaceIds: new Set(readable),
    spaceFolders: new Map([...spaceFolderMap(["sA", "sB"]), ...productSpaceFolderMap(["pA"], ["sA", "sB"])]),
  });

test("thư mục space dưới sản phẩm: ẩn (cả cây con) với người không đọc được space; thư mục sản phẩm + 'Theo space' của sản phẩm vẫn thấy", () => {
  const outsider = hiddenMemoryFolderIds(PRODUCT_FOLDERS, productAccess(["sB"]));
  assert.ok(outsider.has(PS_A));
  assert.ok(outsider.has(PS_GONE), "space đã xoá → chỉ admin");
  assert.ok(!outsider.has("fpA") && !outsider.has(productBySpaceFolderId("pA")));
  const member = hiddenMemoryFolderIds(PRODUCT_FOLDERS, productAccess(["sA"]));
  assert.ok(!member.has(PS_A));
  assert.ok(member.has(PS_GONE));
  assert.equal(hiddenMemoryFolderIds(PRODUCT_FOLDERS, productAccess([], true)).size, 0);
  // Không có ánh xạ (sản phẩm đã xoá, trùng băm) → ẩn.
  assert.ok(hiddenMemoryFolderIds(PRODUCT_FOLDERS, access({ readableSpaceIds: new Set(["sA"]) })).has(PS_A));
});

test("việc ở space riêng ghi vào sản phẩm → không lộ qua cây (UI + tìm kiếm dùng cây) hay GET /memory/corp (tầng sản phẩm)", () => {
  const outsiderHidden = hiddenMemoryFolderIds(PRODUCT_FOLDERS, productAccess(["sB"]));
  const tree = flattenTree(buildMemoryTree(PRODUCT_FOLDERS, new Map([[PS_A, 2]]), { hiddenFolderIds: outsiderHidden })).map((n) => n.id);
  assert.ok(tree.includes("fpA"));
  assert.ok(!tree.includes(PS_A) && !tree.includes("psAchild"));
  // Bot / người khác làm việc của sản phẩm pA ở space sB: tầng sản phẩm không có thư mục của sA.
  const target = { projectFolderId: null, spaceFolderId: spaceFolderId("sB"), productFolderId: "fpA" };
  const outsider = collectLevelFolders(PRODUCT_FOLDERS, target, outsiderHidden);
  assert.ok(outsider.levels.product.includes("fpA"));
  assert.ok(!outsider.levels.product.includes(PS_A) && !outsider.levels.product.includes("psAchild"));
  // Thành viên sA thấy (cả Lưu trữ bên trong, đánh dấu lưu trữ).
  const member = collectLevelFolders(PRODUCT_FOLDERS, { ...target, spaceFolderId: spaceFolderId("sA") }, hiddenMemoryFolderIds(PRODUCT_FOLDERS, productAccess(["sA"])));
  assert.ok(member.levels.product.includes(PS_A));
  assert.ok(member.archivedFolderIds.includes("psAchild"));
});
