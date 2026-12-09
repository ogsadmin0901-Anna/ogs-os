import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

// OGS-83: chặn ghi (Chỉ đọc) phải đặt ở CHỖ CHUNG của route agent. Quét mọi route /api/agent/v1: route có lệnh ghi (POST / PUT / PATCH /
// DELETE) phải đi qua agentRoute (lib/agent/api.ts — có cổng agentWriteGate) hoặc tự gọi agentWriteGate; chỉ 3 route báo trạng thái /
// mức dùng / đang gõ được miễn (controlExempt). Thêm route ghi mới mà quên cổng → test đỏ.

const ROOT = path.join(process.cwd(), "src/app/api/agent/v1");
const EXEMPT_ALLOWED = new Set(["status/route.ts", "usage/route.ts", "inbox/[channelId]/typing/route.ts"]);

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? routeFiles(full) : name === "route.ts" ? [full] : [];
  });
}

test("mọi route ghi của agent đi qua cổng Chỉ đọc; chỉ route báo trạng thái được miễn", () => {
  const files = routeFiles(ROOT);
  assert.ok(files.length > 20, "không thấy route agent");
  const exempt: string[] = [];
  for (const file of files) {
    const rel = path.relative(ROOT, file).split(path.sep).join("/");
    const src = readFileSync(file, "utf8");
    const writes = /export (const|async function) (POST|PUT|PATCH|DELETE)\b/.test(src);
    if (!writes) continue;
    const gated = /export const (POST|PUT|PATCH|DELETE) = agentRoute/.test(src) || src.includes("agentWriteGate(");
    assert.ok(gated, `${rel}: lệnh ghi không qua agentRoute / agentWriteGate`);
    if (src.includes("controlExempt: true")) exempt.push(rel);
  }
  assert.deepEqual(exempt.sort(), [...EXEMPT_ALLOWED].sort());
});

test("API giao việc kiểm cờ Dừng: /pending, /tasks (tasks.ts), /inbox, /groups/inbox", () => {
  const read = (p: string) => readFileSync(path.join(process.cwd(), p), "utf8");
  assert.match(read("src/app/api/agent/v1/pending/route.ts"), /isAgentStopped\(session\.user\.id\)/);
  assert.match(read("src/app/api/agent/v1/inbox/route.ts"), /isAgentStopped\(session\.user\.id\)/);
  assert.match(read("src/app/api/agent/v1/groups/inbox/route.ts"), /isAgentStopped\(session\.user\.id\)/);
  const tasks = read("src/lib/agent/tasks.ts");
  assert.equal((tasks.match(/if \(await isAgentStopped\(session\.user\.id\)\) return \[\];/g) ?? []).length, 2, "listTasks + listUnstartedTasks");
});
