import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

// OGS-374 — TEST RÀ xoá mềm Task / Project: việc / dự án đã xoá không được lọt ra màn hình, số liệu, API, agent.
//  1. Client `db` (src/lib/db.ts) bọc MỌI truy vấn bằng scopeSoftDeleteArgs → truy vấn ORM tự có điều kiện.
//  2. Đường vòng bị chặn ở đây: bỏ lọc (runIncludingDeleted) chỉ ở trang Đã xoá / khôi phục của CEO; SQL thô đọc bảng việc / dự án phải tự lọc
//     deleted_at (hoặc chỉ khoá dòng / lấy số kế tiếp — ghi lý do); dbUnscoped (đồng bộ Google) tự lọc deletedAt.
//  3. Xoá Task / Project không còn xoá hẳn dòng / file R2; khôi phục chỉ CEO.

const ROOT = join(__dirname, "..", "..");
const SRC = join(ROOT, "src");

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith(".d.ts")) out.push(full);
  }
  return out;
}

const FILES = sourceFiles(SRC).map((full) => ({ rel: relative(ROOT, full).replace(/\\/g, "/"), text: readFileSync(full, "utf8") }));
const read = (rel: string) => FILES.find((f) => f.rel === rel)?.text ?? readFileSync(join(ROOT, rel), "utf8");

/** SQL thô đọc / ghi bảng work_item / space_project (không qua bộ lọc của `db`) — mỗi chỗ ghi vì sao an toàn với dòng đã xoá. */
const RAW_SQL_SOFT_DELETE_REVIEWED: Record<string, string> = {
  "src/actions/agent-repos.ts": "đếm việc theo repo — đã loại deleted_at",
  "src/actions/milestones.ts": "khoá dòng FOR UPDATE theo id đã đọc qua `db`",
  "src/actions/project-activity.ts": "khoá dòng dự án FOR UPDATE theo id đã đọc qua `db`",
  "src/lib/agent/discovery.ts": "chỉ lấy id ứng viên, đọc lại bằng `db` (đã lọc)",
  "src/lib/agent/task-ref.ts": "khoá dòng FOR UPDATE sau khi đã kiểm quyền",
  "src/lib/crm/deal-server.ts": "số DEAL kế tiếp tính cả deal đã xoá (không cấp lại mã) + khoá dòng",
  "src/lib/import/project-import-db.ts": "số PRJ kế tiếp tính cả dự án đã xoá (không cấp lại mã)",
  "src/lib/intake-decide.ts": "ghi thứ tự Discovery (UPDATE) theo id đã đọc qua `db`",
  "src/lib/projects/client-project-store.ts": "khoá dòng dự án FOR UPDATE",
  "src/lib/projects/plan-approve.ts": "khoá dòng FOR UPDATE theo id đã đọc qua `db`",
  "src/lib/projects/plan-leave.ts": "khoá dòng FOR UPDATE theo id đã đọc qua `db`",
  "src/lib/projects/project-code-change-db.ts": "bộ đếm PRJ tính cả dự án đã xoá (mã đã xoá không cấp lại)",
  "src/lib/projects/project-code-db.ts": "số PRJ kế tiếp tính cả dự án đã xoá (không cấp lại mã)",
  "src/lib/search/search-core.ts": "chỉ lấy id khớp chữ; dòng + số đếm đọc lại bằng `db` (đã lọc)",
  "src/lib/time-block-task-minutes.ts": "chỉ cộng phút của id việc người gọi đã đọc qua `db` (đã lọc)",
  "src/lib/work-item-reminder.ts": "đánh dấu đã nhắc (UPDATE) theo id đã đọc qua `db`",
  "src/lib/work-rollover.ts": "tự dời Ngày làm — đã loại việc đã xoá (và subtask của việc đã xoá)",
  "src/lib/work-week/minutes.ts": "tổng phút: dòng theo ngày đọc lại id qua `db`; tổng báo cáo ngày đã loại deleted_at",
};

const SOFT_TABLES = /"?\b(work_item|space_project)\b"?(?!_)/;

function rawSqlNodes(sf: ts.SourceFile): ts.Node[] {
  const found: ts.Node[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isTaggedTemplateExpression(node) && /\$(queryRaw|executeRaw)$/.test(node.tag.getText(sf))) found.push(node);
    if (ts.isCallExpression(node) && /\$(queryRaw|executeRaw)(Unsafe)?$/.test(node.expression.getText(sf))) found.push(node);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

test("client `db` bọc mọi truy vấn bằng bộ lọc xoá mềm (và bỏ lọc chỉ trong runIncludingDeleted)", () => {
  const dbFile = read("src/lib/db.ts");
  assert.match(dbFile, /scopeSoftDeleteArgs\(softDeleteIndex, model, operation, scoped\)/);
  assert.match(dbFile, /detachDeletedRows\(softDeleteIndex, model, scoped, softScoped, result\)/);
  assert.match(dbFile, /isIncludingDeleted\(\)/);
});

test("bỏ lọc xoá mềm (runIncludingDeleted) chỉ ở trang Đã xoá / khôi phục / dải Đã xoá của CEO", () => {
  const users = FILES.filter((f) => /\brunIncludingDeleted(<[^>]*>)?\(/.test(f.text)).map((f) => f.rel).sort();
  assert.deepEqual(users, ["src/actions/trash.ts", "src/lib/soft-delete.ts", "src/lib/trash/trash-server.ts"]);
});

test("mọi action của trang Đã xoá kiểm CEO V6.3 ngay sau requireAuth", () => {
  const text = read("src/actions/trash.ts");
  const fns = [...text.matchAll(/export async function (\w+)\(/g)].map((m) => m[1]);
  assert.deepEqual(fns.sort(), ["listDeletedItems", "restoreProject", "restoreWorkItem"]);
  for (const fn of fns) {
    const body = text.slice(text.indexOf(`export async function ${fn}(`));
    const lines = body.split("\n").slice(1, 3).map((l) => l.trim());
    assert.deepEqual(lines, ["const session = await requireAuth();", "await assertTrashAccess(session);"], fn);
  }
  // Cổng: CEO trên phiên (loại agent / MCP / bot) + cột v63_role = ceo, người thật.
  const gate = read("src/lib/trash/trash-server.ts");
  assert.match(gate, /if \(!isCeoCaller\(session\)\) return false;\s+return isSystemCeoUser\(session\.user\.id\);/);
});

test("SQL thô đụng bảng việc / dự án chỉ ở chỗ đã rà xoá mềm", () => {
  const offenders: string[] = [];
  for (const f of FILES) {
    if (!/\$(queryRaw|executeRaw)/.test(f.text)) continue;
    const sf = ts.createSourceFile(f.rel, f.text, ts.ScriptTarget.Latest, true);
    for (const node of rawSqlNodes(sf)) {
      if (SOFT_TABLES.test(node.getText(sf)) && !(f.rel in RAW_SQL_SOFT_DELETE_REVIEWED)) {
        offenders.push(`${f.rel}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
      }
    }
  }
  assert.deepEqual(offenders, [], "SQL thô đọc work_item / space_project chưa rà xoá mềm — lọc deleted_at rồi thêm vào RAW_SQL_SOFT_DELETE_REVIEWED");
  const stale = Object.keys(RAW_SQL_SOFT_DELETE_REVIEWED).filter((rel) => {
    const f = FILES.find((x) => x.rel === rel);
    return !f || !/\$(queryRaw|executeRaw)/.test(f.text);
  });
  assert.deepEqual(stale, []);
  assert.match(read("src/actions/agent-repos.ts"), /"deleted_at" IS NULL/);
  assert.match(read("src/lib/work-rollover.ts"), /w\."deleted_at" IS NULL/);
  assert.match(read("src/lib/work-week/minutes.ts"), /w\."deleted_at" IS NULL AND sw\."deleted_at" IS NULL/);
});

test("đồng bộ Google (dbUnscoped) tự loại việc đã xoá — xoá thì gỡ sự kiện, khôi phục thì đẩy lại", () => {
  const push = read("src/lib/google/os-push.ts");
  assert.match(push, /where: \{ id: \{ in: itemIds \}, deletedAt: null \}/);
  assert.match(push, /where: \{ id: \{ in: subtaskIds \}, workItem: \{ is: \{ deletedAt: null \} \} \}/);
  assert.match(read("src/actions/trash.ts"), /schedulePush\(\[\{ kind: "work_item", id: item\.id \}/);
  assert.match(read("src/actions/work-item-delete.ts"), /schedulePush\(\[\{ kind: "work_item", id: item\.id \}/);
});

test("xoá Task / Project = xoá mềm + audit_log: không còn xoá hẳn dòng, subtask, Bug, file R2", () => {
  const del = read("src/actions/work-item-delete.ts");
  assert.doesNotMatch(del, /workItem\.delete\(|subtask\.deleteMany|bug\.deleteMany|DeleteObjectCommand/);
  assert.match(del, /data: \{ deletedAt: new Date\(\), deletedById: session\.user\.id \}/);
  assert.match(del, /action: "work_item\.delete"/);
  const projects = read("src/actions/projects.ts");
  const body = projects.slice(projects.indexOf("export async function deleteProject("), projects.indexOf("export async function changeProjectCode("));
  assert.doesNotMatch(body, /spaceProject\.delete\(/);
  assert.match(body, /data: \{ deletedAt: new Date\(\), deletedById: session\.user\.id \}/);
  assert.match(body, /action: "project\.delete"/);
  const trash = read("src/actions/trash.ts");
  assert.match(trash, /action: "work_item\.restore"/);
  assert.match(trash, /action: "project\.restore"/);
});

test("file SQL chỉ thêm (IF NOT EXISTS), không BEGIN / COMMIT, không sửa dòng cũ", () => {
  const sql = readFileSync(join(ROOT, "prisma", "sql", "2026-12-29-ogs374-soft-delete.sql"), "utf8");
  const code = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
  assert.doesNotMatch(code, /^\s*(BEGIN|COMMIT|UPDATE|DELETE)\b/m);
  assert.doesNotMatch(code, /^\\/m);
  for (const table of ["work_item", "space_project"]) {
    assert.match(code, new RegExp(`ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMPTZ\\(3\\);`));
    assert.match(code, new RegExp(`ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "deleted_by_id" VARCHAR\\(30\\);`));
  }
});
