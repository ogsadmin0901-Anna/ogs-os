// node:test — chạy: npx tsx --test src/lib/ceo/ceo-alerts-wiring.test.ts
// OGS-192 (tab AI-Powered Management): kiểm nối dây ở mã nguồn — API 403 TRƯỚC khi đọc (AC6), không gửi thông báo / tin nhắn, không
// gọi AI, không dùng cached() cho số CEO (AC7, bẫy OGS-191), tab đã gắn vào trang /ceo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CEO_TABS_UNDER_CONSTRUCTION } from "./goal-business-model";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

const ROUTES = ["src/app/api/v1/ceo-alerts/route.ts", "src/app/api/v1/ceo-alerts/seen/route.ts", "src/app/api/v1/ceo-alerts/thresholds/route.ts"];
const CODE = ["src/lib/ceo/ceo-alerts-server.ts", "src/lib/ceo/ceo-alerts-model.ts", "src/actions/ceo-alerts.ts", ...ROUTES];

test("AC6: mọi handler API kiểm quyền CEO (403) ở dòng đầu, trước khi đọc / ghi", () => {
  for (const file of ROUTES) {
    const src = read(file);
    const handlers = src.split(/export const (?:GET|POST|PUT) = apiV1Route/).slice(1);
    assert.ok(handlers.length > 0, file);
    for (const h of handlers) {
      const firstStmt = h.split("\n")[1].trim();
      assert.equal(firstStmt, "if (!(await canUseCeoAlerts(session))) throw new ApiV1Error(403, FORBIDDEN_BODY.error);", file);
    }
  }
  const actions = read("src/actions/ceo-alerts.ts");
  assert.equal(actions.match(/const session = await requireCeoAlertsUser\(\);/g)?.length, 2);
});

test("AC7: không gửi thông báo / tin nhắn, không gọi AI, không cached()", () => {
  for (const file of CODE) {
    const src = read(file);
    assert.doesNotMatch(src, /createNotification|@\/lib\/notify|sendMessage|@\/lib\/chat/, file);
    assert.doesNotMatch(src, /anthropic|openai|@\/lib\/ai\//i, file);
    assert.doesNotMatch(src, /\bcached\(/, file);
    assert.doesNotMatch(src, /workItem\.create|quickCreateWorkItem|createTaskCore/, file);
  }
});

test("tab Quản trị bằng AI đã gắn vào /ceo (không phải 'Đang làm'), sau cổng quyền CEO (OGS-337)", () => {
  assert.equal(CEO_TABS_UNDER_CONSTRUCTION.has("ai"), false);
  const page = read("src/app/(dashboard)/ceo/page.tsx");
  assert.match(page, /if \(tab === "ai"\) return <CeoAiTab session=\{session\} locale=\{locale\} shell=\{shell\} \/>;/);
  const gate = page.indexOf("if (!(await canUseCeoRadar(session))) forbidden();");
  assert.ok(gate > 0 && gate < page.indexOf("<CeoAiTab"));
});
