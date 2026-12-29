import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// OGS-330 — ngoại lệ CEO khi tạo việc: kiểm nguồn các chỗ nối (luật thuần ceoOpensArea có test ở task-area-model.test.ts).
const read = (...parts: string[]) => readFileSync(join(__dirname, ...parts), "utf8");

test("OGS-330: listAreaSpaces — CEO chỉ bỏ kiểm thành viên ở space riêng của Không gian (CRM / FIN / PEP), OS giữ luật thành viên", () => {
  const src = read("create-task-core.ts");
  const body = src.slice(src.indexOf("export async function listAreaSpaces"), src.indexOf("/** Việc Finance / People lưu ở space HR & FIN"));
  assert.match(body, /const ceoOpen = !isAdmin && !finCreator && !!homeKey && ceoOpensAreaFor\(/);
  assert.match(body, /const memberOnly = area === "INTERNAL" \|\| area === "GENERAL" \|\| \(!isAdmin && !finCreator && !ceoOpen\)/);
  assert.match(body, /ceoOpen\s*\? \{ OR: \[\{ key: \{ equals: homeKey, mode: "insensitive" as const \} \}, \{ members: \{ some: \{ userId \} \} \}\] \}/);
  assert.match(body, /\(ceoOpen && isAreaHomeSpace\(area, s\.key\)\)/);
});

test("OGS-330: tạo việc — máy chủ kiểm lại ngoại lệ CEO, tự giao cho mình, thêm CEO làm Thành viên space trong cùng giao dịch", () => {
  const core = read("create-task-core.ts");
  assert.match(core, /resolveClientsTaskTarget\(session, customer, ceoSpace \? \{ canCreate: true \} : undefined\)/);
  assert.match(core, /finCreator,\s+ceoOpen: ceoSpace !== null,/);
  assert.match(core, /joinSpaceId: ceoSpace && !ceoSpace\.member \? spaceId : null/);
  assert.match(core, /if \(plan\.joinSpaceId\) await joinSpaceAsMember\(tx, plan\.joinSpaceId, plan\.userId\)/);
  const create = read("..", "work-item-create.ts");
  // Đã là thành viên → không đổi vai trò (OGS-375: hàm thêm thành viên chuyển sang work-item-create.ts, dùng chung).
  assert.match(create, /export async function joinSpaceAsMember[\s\S]*?update: \{\},/);
  assert.match(create, /opts\.ceoOpen === true && \(await ceoOpenSpaceOf\(session, input\.spaceId\)\) !== null/);
  assert.match(create, /const selfId = finCreator \|\| ceoOpen \? session\.user\.id : null/);
  // OGS-201 vẫn áp (CEO không kèm vai Finance không tạo việc Tài chính).
  assert.match(create, /assertFinTaskWritable\(session, \[areaFields\.area\], "create"\)/);
  const server = read("ceo-creator-server.ts");
  assert.match(server, /if \(isSystemAdmin\(session\) \|\| isAiCaller\(\) \|\| !isId\(spaceId\)\) return null/);
});
