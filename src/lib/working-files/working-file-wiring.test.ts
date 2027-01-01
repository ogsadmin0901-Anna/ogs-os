import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hrNavTabs, type HrNavAccess } from "@/lib/hr/people-nav-model";

// OGS-302 — nối dây quyền Ở MÁY CHỦ của tab Working File (không chỉ ẩn tab): mọi action đọc / ghi kiểm quyền CEO / vai gộp TRƯỚC khi chạm
// DB; trang Tài chính / Nhân sự chỉ dựng tab khi máy chủ xác nhận quyền; tab Working link của Khách hàng vẫn dùng đúng action cũ.

const root = join(__dirname, "..", "..", "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

function body(src: string, name: string): string {
  const start = src.indexOf(`export async function ${name}(`);
  assert.ok(start >= 0, `không thấy ${name}`);
  const next = src.indexOf("\nexport ", start + 10);
  return src.slice(start, next < 0 ? undefined : next);
}

const before = (b: string, first: string, later: string, fn: string) => {
  const i = b.indexOf(first);
  const j = b.indexOf(later);
  assert.ok(i >= 0, `${fn}: thiếu ${first}`);
  assert.ok(j > i, `${fn}: ${later} chạy trước ${first}`);
};

test("AC2: loader đọc danh sách kiểm quyền trước, không có quyền → null (không đọc dòng nào)", () => {
  const src = read("src/lib/working-files/working-file-server.ts");
  const load = body(src, "loadWorkingFiles");
  before(load, "if (!canAccessWorkingFiles(actor)) return null;", "db.officeWorkingFile.findMany(", "loadWorkingFiles");
  const req = body(src, "requireWorkingFileActor");
  assert.match(req, /if \(!canAccessWorkingFiles\(actor\)\) throw new ActionError\(WORKING_FILE_MSG\.denied\)/);
});

test("AC2 / AC3: mọi action dòng kiểm quyền (guard) trước khi đọc / ghi; xoá kiểm CEO / người thêm", () => {
  const src = read("src/actions/working-files.ts");
  const guard = src.slice(src.indexOf("async function guard("), src.indexOf("async function findFile("));
  before(guard, "requireWorkingFileActor(session)", "isWorkingFileArea(area)", "guard");
  for (const [fn, write] of [
    ["createWorkingFile", "db.officeWorkingFile.create("],
    ["updateWorkingFile", "db.officeWorkingFile.update("],
    ["setWorkingFileStatus", "db.officeWorkingFile.update("],
    ["deleteWorkingFile", "db.officeWorkingFile.delete("],
  ] as const) {
    const b = body(src, fn);
    before(b, "await guard(area)", write, fn);
    if (fn !== "createWorkingFile") before(b, "await guard(area)", "findFile(", fn);
  }
  before(body(src, "deleteWorkingFile"), "if (!canDeleteWorkingFile(actor, file)) throw", "db.officeWorkingFile.delete(", "deleteWorkingFile");
  // Link phải thuộc đúng khu đang mở.
  assert.match(src, /if \(!file \|\| file\.area !== WORKING_FILE_AREA_DB\[area\]\) throw new ActionError\(WORKING_FILE_MSG\.notFound\)/);
});

test("AC2: mọi action cột kiểm quyền trước khi đọc / ghi; cột hệ thống không xoá", () => {
  const src = read("src/actions/working-file-columns.ts");
  const guard = src.slice(src.indexOf("async function assertConfigure("), src.indexOf("async function findColumn("));
  assert.match(guard, /await requireWorkingFileActor\(session\);/);
  for (const fn of ["createWorkingFileColumn", "updateWorkingFileColumn", "setWorkingFileColumnHidden", "reorderWorkingFileColumns", "deleteWorkingFileColumn"]) {
    const b = body(src, fn);
    before(b, "await assertConfigure(area)", "db.", fn);
  }
  before(body(src, "deleteWorkingFileColumn"), "if (isLockedColumn(column)) throw", "db.$transaction(", "deleteWorkingFileColumn");
});

test("AC1 / AC2: /finance — tab Working File chỉ khi có quyền; mở thẳng ?tab=files không có quyền → 403", () => {
  const page = read("src/app/(dashboard)/finance/page.tsx");
  assert.match(page, /const canFiles = await canSeeWorkingFiles\(session\);/);
  assert.match(page, /if \(!canFiles && FINANCE_WORKING_FILE_TABS\.includes\(loc\.tab\)\) forbidden\(\);/);
  assert.match(page, /\.filter\(\(x\) => canFiles \|\| !FINANCE_WORKING_FILE_TABS\.includes\(x\.key\)\)/);
  const tab = page.slice(page.indexOf('case "files": {'));
  // OGS-396: bản FIN Studio V4 — loader tự kiểm quyền (null = không đọc dòng nào) → 403.
  assert.match(tab, /const data = await loadFinWorkingFiles\(session\);\n\s*if \(!data\) forbidden\(\);/);
  assert.match(tab, /<FinWorkingFilesTab data=\{data\} \/>/);
  const load = body(read("src/lib/working-files/working-file-server.ts"), "loadFinWorkingFiles");
  before(load, "if (!canAccessWorkingFiles(actor)) return null;", "loadWorkingFiles(session", "loadFinWorkingFiles");
});

test("OGS-396 AC5 / AC7: lưu cột theo người + xuất CSV kiểm quyền ở máy chủ trước khi đọc / ghi; cấu trúc cột Tài chính chỉ CEO", () => {
  const prefs = read("src/actions/fin-working-files.ts");
  const save = body(prefs, "saveFinWorkingFileColumns");
  before(save, "await requireWorkingFileActor(session)", "db.officeWorkingFileColumnPref", "saveFinWorkingFileColumns");
  // Chỉ ghi dòng của chính người gọi.
  assert.match(save, /userId: actor\.userId/);
  assert.doesNotMatch(save, /userId: (?!actor\.userId)/);
  const route = read("src/app/api/finance/working-files/export/route.ts");
  before(route, 'if (!session) return plain("Unauthorized", 401);', "loadFinWorkingFiles(session)", "export route");
  before(route, 'if (!data) return plain("Forbidden", 403);', "toCsv(", "export route");
  const cols = read("src/actions/working-file-columns.ts");
  assert.match(cols, /if \(area === "finance" && !actor\.isCeo\) throw new ActionError\(WORKING_FILE_MSG\.columnsCeoOnly\);/);
  before(body(cols, "deleteWorkingFileColumn"), 'if (a === "finance" && column.key === "type") throw', "db.$transaction(", "deleteWorkingFileColumn");
});

test("AC1 / AC2: /hr — tab Working File chỉ khi có quyền; trang /hr/files không có quyền → về Việc của tôi", () => {
  const base: HrNavAccess = { canManage: true, canViewRoles: true, canViewUsers: true, canReassign: true, canSalary: true };
  assert.equal(hrNavTabs(base).some((t) => t.key === "files"), false);
  assert.equal(hrNavTabs({ ...base, canFiles: false }).some((t) => t.key === "files"), false);
  assert.deepEqual(hrNavTabs({ ...base, canFiles: true }).at(-1), { key: "files", href: "/hr/files", paths: ["/hr/files"], subs: [], extra: null });
  assert.match(read("src/lib/hr/access.ts"), /canSeeWorkingFiles\(session\)/);
  const page = read("src/app/(dashboard)/hr/files/page.tsx");
  // OGS-424: bản People Studio (bảng kiểu FIN) — loader tự kiểm quyền, null = không đọc dòng nào.
  assert.match(page, /loadPeopleWorkingFiles\(session\)/);
  before(page, 'if (!data) redirect(deniedRedirectHref(MY_WORK_HREF, "hr"));', "<PeopleWorkingFilesTab data={data} />", "HrFilesPage");
});

test("OGS-424 AC2: máy chủ lọc file Lương TRƯỚC khi dựng dòng gửi ra; action kiểm quyền theo từng file + chặn trùng trước khi ghi", () => {
  const server = read("src/lib/working-files/working-file-server.ts");
  const load = body(server, "loadWorkingFiles");
  before(load, 'area === "hr" ? loadPeopleFileAccess(actor) : null', "const files = access ? visiblePeopleFiles(allFiles, access) : allFiles;", "loadWorkingFiles");
  before(load, "const files = access ? visiblePeopleFiles(allFiles, access) : allFiles;", "files.slice(0, LIMIT)", "loadWorkingFiles");
  const people = body(server, "loadPeopleWorkingFiles");
  before(people, "if (!canAccessWorkingFiles(actor)) return null;", 'loadWorkingFiles(session, "hr")', "loadPeopleWorkingFiles");
  // Quyền lương = canAccessSalary (bot / MCP / API → false).
  assert.match(body(server, "loadPeopleFileAccess"), /canSalary: await canAccessSalary\(actor\.userId\)/);

  const src = read("src/actions/working-files.ts");
  const find = src.slice(src.indexOf("async function findFile("), src.indexOf("function assertPeopleType("));
  assert.match(find, /if \(access && !canSeePeopleFile\(file\.values, access\)\) throw new ActionError\(WORKING_FILE_MSG\.notFound\);/);
  for (const fn of ["updateWorkingFile", "setWorkingFileStatus", "deleteWorkingFile"]) assert.match(body(src, fn), /findFile\(a, fileId, (access|await accessOf\(a, actor\))\)/, fn);
  const create = body(src, "createWorkingFile");
  before(create, "assertPeopleType(access, parsed.value.values);", "db.officeWorkingFile.create(", "createWorkingFile");
  before(create, "await assertNoPeopleDuplicate(a, parsed.value.url, null);", "db.officeWorkingFile.create(", "createWorkingFile");
  const update = body(src, "updateWorkingFile");
  before(update, "assertPeopleType(access, parsed.value.values);", "db.officeWorkingFile.update(", "updateWorkingFile");
  before(update, "await assertNoPeopleDuplicate(a, parsed.value.url, file.id);", "db.officeWorkingFile.update(", "updateWorkingFile");
  // Trùng: so với MỌI file Nhân sự, chỉ báo "Link này đã có" (không lộ tên).
  assert.match(src, /if \(findPeopleDuplicate\(url, files, exceptId\)\) throw new ActionError\(WORKING_FILE_MSG\.duplicate\);/);

  const cols = read("src/actions/working-file-columns.ts");
  assert.match(cols, /if \(area === "hr" && !actor\.isCeo\) throw new ActionError\(WORKING_FILE_MSG\.columnsCeoOnlyHr\);/);
  before(body(cols, "deleteWorkingFileColumn"), 'if (a === "hr" && column.key === "type") throw', "db.$transaction(", "deleteWorkingFileColumn");
  before(body(cols, "updateWorkingFileColumn"), 'if (a === "hr" && column.key === "type" && type !== column.type) throw', "db.$transaction(", "updateWorkingFileColumn");
  const prefs = body(read("src/actions/people-working-files.ts"), "savePeopleWorkingFileColumns");
  before(prefs, "await requireWorkingFileActor(session)", "db.officeWorkingFileColumnPref", "savePeopleWorkingFileColumns");
  assert.doesNotMatch(prefs, /userId: (?!actor\.userId)/);
  // Không có nút Xuất CSV ở People (G5).
  assert.match(read("src/components/hr/people-working-files-tab.tsx"), /exportHref: null,/);
});

test("AC5: tab Working link của Khách hàng vẫn gọi đúng action cũ của khách; Working File giữ bảng chung", () => {
  const src = read("src/components/clients/clients-links-tab.tsx");
  for (const fn of [
    // OGS-359: Tất cả khách → khách chọn ở ô Khách hàng của hộp Thêm.
    "createCustomerWorkingLink(spaceId, customerId ?? picked ?? \"\", draft)",
    "updateCustomerWorkingLink(spaceId, linkId, draft)",
    "setCustomerWorkingLinkStatus(spaceId, linkId, status)",
    "deleteCustomerWorkingLink(spaceId, linkId)",
    "createWorkingLinkColumn(spaceId, draft)",
    "updateWorkingLinkColumn(spaceId, columnId, draft)",
    "setWorkingLinkColumnHidden(spaceId, columnId, hidden)",
    "reorderWorkingLinkColumns(spaceId, ids)",
    "deleteWorkingLinkColumn(spaceId, columnId)",
  ]) {
    assert.ok(src.includes(fn), fn);
  }
  // OGS-359: Client Studio Tab 3 dựng bảng riêng theo mockup nhưng dùng lại hộp Thêm / Sửa / Chi tiết / Sửa cột của bảng chung.
  assert.match(src, /import \{ LinkDetailDialog, LinkFormDialog, type WorkingLinkBoardCopy, type WorkingLinkRowApi \} from "@\/components\/working-links\/working-link-board";/);
  assert.match(src, /listCustomerWorkingLinks\(spaceId, \{ customerId, query: q,/);
  // Working File vẫn dùng đúng bảng chung (không bật phần mới của Client Studio), không có bản sao riêng.
  assert.match(read("src/components/working-files/working-files-tab.tsx"), /<WorkingLinkBoard data=\{data\} api=\{api\} columnApi=\{columnApi\} copy=\{copy\} \/>/);
});
