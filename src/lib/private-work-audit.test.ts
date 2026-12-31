import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { Prisma } from "@prisma/client";
import { PRIVACY_UNGUARDED_RELATIONS, buildPrivacyIndex } from "./private-work-model";

// OGS-175 — TEST RÀ: mọi truy vấn việc phải đi qua hàm lọc Riêng tư.
//  1. Client `db` (src/lib/db.ts) bọc MỌI truy vấn Prisma bằng scopePrivateArgs → truy vấn ORM tự có điều kiện, không file nào phải nhớ.
//  2. Đường vòng qua bộ lọc bị chặn ở đây: tạo PrismaClient khác, import dbUnscoped, SQL thô đụng bảng việc, aggregate tính tổng.
//  3. Model mới gắn với việc tự được lọc (suy từ schema); quan hệ cố ý không lọc phải ghi lý do trong PRIVACY_UNGUARDED_RELATIONS.
// Thêm 1 chỗ vòng qua bộ lọc mà chưa xử lý Riêng tư → test đỏ: tự lọc (vd `"is_private" = false`) rồi thêm vào danh sách dưới đây kèm lý do.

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
const parse = (rel: string, text: string) => ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true);

/** File được dùng client gốc (không lọc) — chỉ để tìm id việc Riêng tư cần ẩn. */
const UNSCOPED_ALLOWED: Record<string, string> = {
  "src/lib/db.ts": "nơi tạo client + tìm id việc Riêng tư để ẩn thông báo",
  "src/lib/notify.ts": "kiểm link thông báo có trỏ tới việc Riêng tư của người khác không (để không ghi)",
  "src/lib/google/os-push.ts":
    "OGS-217 đẩy việc sang Google Calendar của PIC, chạy nền không theo người xem (`db` ẩn việc Riêng tư → tưởng đã xoá). Việc Riêng tư chỉ đẩy \"Bận (OS)\" + link lên lịch của chính PIC (= người tạo), không trả nội dung cho ai",
};

/**
 * SQL thô đụng bảng việc / thứ gắn với việc (không qua bộ lọc của `db`). Mỗi chỗ ghi vì sao an toàn.
 * Thêm SQL thô mới đọc nội dung / số đếm việc → tự lọc Riêng tư rồi thêm vào đây.
 */
const RAW_SQL_REVIEWED: Record<string, string> = {
  "src/actions/milestones.ts": "khoá dòng FOR UPDATE theo id sau khi đã kiểm quyền",
  "src/actions/agent-repos.ts": "đếm việc theo repo — đã loại is_private",
  "src/lib/time-block-task-minutes.ts": "chỉ cộng phút của id việc người gọi đã đọc qua `db` (đã lọc)",
  "src/lib/work-week/minutes.ts": "phút theo id việc đã lọc; tổng phút báo cáo ngày đã loại việc Riêng tư của người khác",
  "src/lib/crm/deal-server.ts": "số DEAL kế tiếp + khoá dòng — không trả nội dung việc",
  "src/lib/import/prisma-store.ts": "nhập / hoàn tác dữ liệu hệ thống (admin), không trả việc cho người xem",
  "src/lib/import/project-import-db.ts": "nhập dự án (admin) — băm / khoá theo id",
  "src/lib/import/data-fix-db.ts": "chuyển dữ liệu cũ V6.3 (OGS-182, lệnh admin `npm run data:v63`) — không trả việc cho người xem",
  "src/lib/agent/discovery.ts": "chỉ lấy id ứng viên, đọc lại bằng `db` (đã lọc)",
  "src/lib/search/search-core.ts": "tìm không dấu (OGS-181): chỉ lấy id khớp chữ, dòng + số đếm đọc lại bằng `db` AND privateWorkWhere",
  "src/lib/agent/task-ref.ts": "khoá dòng FOR UPDATE sau khi đã kiểm quyền",
  "src/lib/intake-decide.ts": "ghi thứ tự Discovery (UPDATE), không đọc nội dung",
  "src/lib/projects/plan-leave.ts": "khoá dòng FOR UPDATE theo id đã đọc qua `db`",
  "src/lib/projects/plan-approve.ts": "khoá dòng FOR UPDATE theo id đã đọc qua `db`",
  "src/lib/work-item-reminder.ts": "đánh dấu đã nhắc (UPDATE) theo id đã đọc qua `db`",
  "src/lib/work-item-create.ts": "khoá số KEY-n (advisory lock)",
  "src/lib/work-rollover.ts": "hệ thống tự dời Ngày làm (UPDATE, OGS-312) — cả việc Riêng tư cũng dời cho chủ việc, không đọc / trả nội dung việc",
  "src/lib/intake-access.ts": "khoá / số thứ tự — không trả nội dung việc",
  "src/lib/meetings/meeting-reminder.ts":
    "OGS-413 nhắc trước cuộc họp: chỉ lấy id cuộc họp (time_block is_meeting) tới mốc nhắc + ghi dấu đã nhắc (meeting_reminder); cuộc họp đọc lại bằng `db`, không đọc / trả nội dung việc",
  "src/lib/crm/clients-work-server.ts":
    "OGS-360 nhãn nguồn tạo: chỉ đọc log tạo (task_activity) của id việc đang hiện — id đã đọc qua `db` (đã lọc Riêng tư + quyền xem)",
};

const WORK_TABLES = /\b(work_item|work_item_link|subtask|subtask_activity|comment|attachment|time_block|time_log|task_activity|work_reminder)\b/;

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

test("chỉ src/lib/db.ts tạo PrismaClient; `db` xuất ra là client đã bọc bộ lọc Riêng tư", () => {
  const creators = FILES.filter((f) => /new PrismaClient\s*\(/.test(f.text)).map((f) => f.rel);
  assert.deepEqual(creators, ["src/lib/db.ts"]);
  const dbFile = FILES.find((f) => f.rel === "src/lib/db.ts")!.text;
  assert.match(dbFile, /export const db = globalForPrisma\.prisma \?\? withPrivateWorkScope\(dbUnscoped\)/);
  assert.match(dbFile, /\$allModels/);
  assert.match(dbFile, /\$allOperations/);
  assert.match(dbFile, /scopePrivateArgs\(privacyIndex, model, operation, args, viewer\)/);
  assert.match(dbFile, /notificationPrivacyWhere/);
});

test("client gốc (dbUnscoped) chỉ dùng ở chỗ đã duyệt", () => {
  const users = FILES.filter((f) => /\bdbUnscoped\b/.test(f.text)).map((f) => f.rel);
  const extra = users.filter((rel) => !(rel in UNSCOPED_ALLOWED));
  assert.deepEqual(extra, [], `dùng dbUnscoped ngoài danh sách: ${extra.join(", ")}`);
});

test("SQL thô đụng bảng việc chỉ ở chỗ đã rà Riêng tư", () => {
  const offenders: string[] = [];
  for (const f of FILES) {
    if (!/\$(queryRaw|executeRaw)/.test(f.text)) continue;
    const sf = parse(f.rel, f.text);
    for (const node of rawSqlNodes(sf)) {
      const text = node.getText(sf);
      const touches = WORK_TABLES.test(text) || /ENTITY_TABLE|entityHashSql|\$\{table\}/.test(text);
      if (touches && !(f.rel in RAW_SQL_REVIEWED)) offenders.push(`${f.rel}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    }
  }
  assert.deepEqual(offenders, [], "SQL thô đụng bảng việc chưa rà Riêng tư — lọc is_private rồi thêm vào RAW_SQL_REVIEWED");
  // Danh sách không giữ file đã hết SQL thô (tránh mở cửa sẵn cho code sau).
  const stale = Object.keys(RAW_SQL_REVIEWED).filter((rel) => {
    const f = FILES.find((x) => x.rel === rel);
    return !f || !/\$(queryRaw|executeRaw)/.test(f.text);
  });
  assert.deepEqual(stale, []);
});

test("aggregate trên việc / subtask chỉ lấy _max / _min (số kế tiếp) — tổng số liệu phải qua bộ lọc", () => {
  const offenders: string[] = [];
  for (const f of FILES) {
    if (!/\.(workItem|subtask)\.aggregate\(/.test(f.text)) continue;
    const sf = parse(f.rel, f.text);
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && /\.(workItem|subtask)\.aggregate$/.test(node.expression.getText(sf))) {
        const arg = node.arguments[0];
        const keys = arg && ts.isObjectLiteralExpression(arg) ? arg.properties.map((p) => p.name?.getText(sf) ?? "?") : ["?"];
        if (!keys.every((k) => k === "where" || k === "_max" || k === "_min")) {
          offenders.push(`${f.rel}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  assert.deepEqual(offenders, []);
});

test("mọi model gắn với việc (khoá ngoại tới WorkItem / Subtask) đều được lọc, trừ quan hệ đã ghi lý do", () => {
  const models = Prisma.dmmf.datamodel.models;
  const index = buildPrivacyIndex(models);
  const unguarded: string[] = [];
  for (const model of models) {
    for (const f of model.fields) {
      if (f.kind !== "object" || f.isList || !f.relationFromFields?.length) continue;
      if (f.type !== "WorkItem" && f.type !== "Subtask") continue;
      const key = `${model.name}.${f.name}`;
      if (key in PRIVACY_UNGUARDED_RELATIONS) continue;
      if (!index.guards.get(model.name)?.some((g) => g.field === f.name)) unguarded.push(key);
    }
  }
  assert.deepEqual(unguarded, []);
  // Danh sách ngoại lệ không chứa quan hệ không còn tồn tại.
  for (const key of Object.keys(PRIVACY_UNGUARDED_RELATIONS)) {
    const [modelName, field] = key.split(".");
    assert.ok(models.find((m) => m.name === modelName)?.fields.some((f) => f.name === field), `${key} không còn trong schema`);
  }
});

test("đường agent / MCP chạy trong ngữ cảnh agent (bộ lọc luôn loại việc Riêng tư); không ngữ cảnh = cũng loại", () => {
  const routeDir = join(SRC, "app", "api", "agent", "v1");
  const routes = sourceFiles(routeDir).filter((full) => full.endsWith("route.ts"));
  assert.ok(routes.length > 10);
  const bare = routes
    .map((full) => ({ rel: relative(ROOT, full), text: readFileSync(full, "utf8") }))
    .filter((r) => !/\bagentRoute\b|\brunAsAgent\(/.test(r.text))
    .map((r) => r.rel);
  assert.deepEqual(bare, [], "route agent không bọc agentRoute / runAsAgent");
  assert.match(readFileSync(join(SRC, "lib", "mcp", "route.ts"), "utf8"), /runAsMcpUser\(/);
  const viewer = readFileSync(join(SRC, "lib", "private-work.ts"), "utf8");
  for (const ctx of ["currentAgentUserId", "currentPersonUserId", "currentMcpUserId", "currentMobileUserId"]) assert.match(viewer, new RegExp(ctx));
});

test("chỉ vòng gửi nhắc việc được thấy cả việc Riêng tư (runAsReminderSweep)", () => {
  const users = FILES.filter((f) => /\brunAsReminderSweep\s*(<[^>]*>)?\s*\(/.test(f.text)).map((f) => f.rel).sort();
  assert.deepEqual(users, ["src/lib/private-work.ts", "src/lib/work-item-reminder.ts"]);
});

test("cache dùng chung (Redis) tính như 'không ai' → không chứa việc Riêng tư", () => {
  assert.match(readFileSync(join(SRC, "lib", "cache.ts"), "utf8"), /runAsSharedReader\(fn\)/);
});

test("tạo / sửa việc kiểm luật Riêng tư (người làm = người tạo, chỉ người tạo bật / tắt)", () => {
  for (const rel of ["src/lib/work-item-create.ts", "src/actions/work-items.ts"]) {
    assert.match(FILES.find((f) => f.rel === rel)!.text, /privateWriteError\(/, rel);
  }
});

test("API v1 tạo / sửa việc: is_private ghi cột is_private, không ánh xạ sang Mức bảo mật (bỏ cách của OGS-171)", () => {
  for (const rel of ["src/lib/tasks/create-task-core.ts", "src/lib/tasks/update-task-core.ts"]) {
    const text = FILES.find((f) => f.rel === rel)!.text;
    assert.doesNotMatch(text, /securityLevelId|privateLevelId|pickPrivateLevel/, rel);
  }
  assert.match(FILES.find((f) => f.rel === "src/lib/tasks/create-task-core.ts")!.text, /isPrivate: input\.isPrivate/);
  assert.match(FILES.find((f) => f.rel === "src/lib/tasks/update-task-core.ts")!.text, /"isPrivate"\] as const/);
  const read = FILES.find((f) => f.rel === "src/lib/tasks/task-core-read.ts")!.text;
  assert.match(read, /isPrivate: row\.isPrivate/);
  assert.doesNotMatch(read, /!!row\.securityLevelId/);
});
