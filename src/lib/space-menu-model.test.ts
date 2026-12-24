import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  applySpaceMenuConfig,
  arrangeSpaceMenu,
  baseSpaceMenu,
  parseSpaceMenuConfig,
  SPACE_MENU_INVALID_CODE,
  SPACE_MENU_SETTINGS_FIXED,
  validateSpaceMenuConfigInput,
} from "./space-menu-model";

const labels = (items: { label: string }[]) => items.map((t) => t.label);
const suffixes = (items: { suffix: string }[]) => items.map((t) => t.suffix);

test("baseSpaceMenu: Scrum thường = menu như trước OGS-1 (không có Feedback)", () => {
  const base = baseSpaceMenu("SCRUM", false);
  assert.deepEqual(labels(base), ["Backlog", "Board", "Daily", "Discovery", "Timeline", "Roadmap", "Projects", "Workload", "Sprints", "Releases", "Search", "Settings"]);
  assert.deepEqual(suffixes(base), ["", "/board", "/daily", "/discovery", "/timeline", "/roadmap", "/projects", "/workload", "/sprints", "/releases", "/search", "/settings"]);
});

test("baseSpaceMenu: space có bảng Feedback → Discovery mở /feedback, không có mục Feedback riêng", () => {
  const base = baseSpaceMenu("SCRUM", true);
  assert.deepEqual(labels(base), ["Backlog", "Board", "Daily", "Discovery", "Timeline", "Roadmap", "Projects", "Workload", "Sprints", "Releases", "Search", "Settings"]);
  assert.equal(base.find((t) => t.code === "discovery")?.suffix, "/feedback");
  assert.equal(base.some((t) => t.code === "feedback"), false);
});

test("baseSpaceMenu: space CRM = bộ tab CRM (không có Sprints / Releases / Discovery)", () => {
  const base = baseSpaceMenu("CRM", false);
  assert.deepEqual(labels(base), ["Backlog", "Việc", "Khách hàng", "Dự án", "Pipeline", "Sheets", "Timeline", "Dashboard", "Search", "Settings"]);
  assert.deepEqual(suffixes(base), ["", "/board", "/customers", "/projects", "/pipeline", "/sheets", "/timeline", "/dashboard", "/search", "/settings"]);
  // OGS-131: tab Board của Clients tên "Việc" — bản dịch theo khoá riêng, không theo mã "board" (tên "Bảng" của space Scrum).
  assert.equal(base.find((t) => t.code === "board")?.labelKey, "work");
});

test("OGS-237: space CRM không còn tab Chiến dịch — cấu hình Menu cũ có campaigns vẫn mở bình thường, Cài đặt → Menu không hiện mục", () => {
  const base = baseSpaceMenu("CRM", false);
  assert.equal(base.some((t) => t.code === "campaigns"), false);
  const saved = parseSpaceMenuConfig({ order: ["customers", "campaigns", "board", "backlog"], hidden: ["campaigns", "timeline"] });
  assert.deepEqual(applySpaceMenuConfig(base, saved).map((t) => t.code), [
    "customers", "board", "backlog", "projects", "pipeline", "sheets", "dashboard", "search", "settings",
  ]);
  assert.equal(arrangeSpaceMenu(base, saved).some((t) => t.code === "campaigns"), false);
  // Lưu lại cấu hình cũ (có campaigns) không lỗi.
  assert.equal(validateSpaceMenuConfigInput({ order: ["campaigns"], hidden: ["campaigns"] }).ok, true);
});

test("bộ tab CRM khớp bản đối chiếu CRM_DEFAULT_TABS trong space-tab-nav.tsx (menu app đọc bản đó)", () => {
  const src = readFileSync(join(process.cwd(), "src/components/spaces/space-tab-nav.tsx"), "utf8");
  const block = src.slice(src.indexOf("CRM: ["), src.indexOf("],", src.indexOf("CRM: [")));
  const pairs = [...block.matchAll(/label: "([^"]*)", suffix: "([^"]*)"/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(pairs, baseSpaceMenu("CRM", false).map((t) => [t.label, t.suffix]));
});

test("baseSpaceMenu: space HR & FIN = Việc · Phê duyệt · Cài đặt (không Sprint / Release / Backlog / Pipeline — OGS-148)", () => {
  const base = baseSpaceMenu("HR_FIN", false);
  assert.deepEqual(base.map((t) => t.code), ["board", "approvals", "settings"]);
  assert.deepEqual(suffixes(base), ["/board", "/approvals", "/settings"]);
  assert.equal(base.find((t) => t.code === "board")?.labelKey, "work");
  // Cấu hình menu cũ có mã Sprints / Backlog → bỏ qua, không hiện.
  assert.deepEqual(applySpaceMenuConfig(base, { order: ["sprints", "backlog", "approvals"], hidden: [] }).map((t) => t.code), ["approvals", "board", "settings"]);
});

test("baseSpaceMenu: space không phải Scrum → không có Discovery / Roadmap / Projects / Workload", () => {
  const base = baseSpaceMenu("DISCOVERY", false);
  assert.deepEqual(labels(base), ["Backlog", "Board", "Daily", "Timeline", "Sprints", "Releases", "Search", "Settings"]);
});

test("OGS-20 AC1: tab Daily ngay sau Board ở mọi loại space trừ CRM", () => {
  for (const [type, feedback] of [["SCRUM", false], ["SCRUM", true], ["DISCOVERY", false]] as const) {
    const codes = baseSpaceMenu(type, feedback).map((t) => t.code);
    assert.equal(codes[codes.indexOf("board") + 1], "daily", `${type} feedback=${feedback}`);
  }
  assert.equal(baseSpaceMenu("CRM", false).some((t) => t.code === "daily"), false);
  // Ẩn được qua Cài đặt → Menu như tab khác.
  const menu = applySpaceMenuConfig(baseSpaceMenu("SCRUM", false), parseSpaceMenuConfig({ order: [], hidden: ["daily"] }));
  assert.equal(menu.some((t) => t.code === "daily"), false);
  assert.deepEqual(validateSpaceMenuConfigInput({ order: ["daily"], hidden: [] }), { ok: true, config: { order: ["daily"], hidden: [] } });
});

test("AC1: chưa có cấu hình → menu giữ nguyên", () => {
  const base = baseSpaceMenu("SCRUM", false);
  assert.deepEqual(applySpaceMenuConfig(base, null), base);
  assert.equal(parseSpaceMenuConfig(null), null);
  assert.equal(parseSpaceMenuConfig("abc"), null);
  assert.equal(parseSpaceMenuConfig([]), null);
});

test("AC2: ẩn Timeline + đưa Sprints lên đầu", () => {
  const base = baseSpaceMenu("SCRUM", false);
  const config = parseSpaceMenuConfig({
    order: ["sprints", "backlog", "discovery", "timeline", "roadmap", "projects", "releases", "search"],
    hidden: ["timeline"],
  });
  const menu = applySpaceMenuConfig(base, config);
  // Board (OGS-35), Workload (OGS-79) chưa có trong cấu hình cũ → mục mới, hiện cuối (trước Settings).
  assert.deepEqual(labels(menu), ["Sprints", "Backlog", "Discovery", "Roadmap", "Projects", "Releases", "Search", "Board", "Daily", "Workload", "Settings"]);
});

test("AC3: Settings luôn cuối, không ẩn được kể cả khi cấu hình ghi ẩn / xếp đầu", () => {
  const base = baseSpaceMenu("SCRUM", false);
  const config = parseSpaceMenuConfig({ order: ["settings", "search"], hidden: ["settings"] });
  const menu = applySpaceMenuConfig(base, config);
  assert.equal(menu.at(-1)?.code, "settings");
  assert.equal(menu[0].code, "search");
  assert.equal(arrangeSpaceMenu(base, config).find((t) => t.code === "settings")?.hidden, false);
});

test("Mục chưa có trong order → hiện, nằm cuối (trước Settings), giữ thứ tự mặc định giữa chúng", () => {
  const base = baseSpaceMenu("SCRUM", false);
  const menu = applySpaceMenuConfig(base, parseSpaceMenuConfig({ order: ["search", "releases"], hidden: [] }));
  assert.deepEqual(labels(menu), ["Search", "Releases", "Backlog", "Board", "Daily", "Discovery", "Timeline", "Roadmap", "Projects", "Workload", "Sprints", "Settings"]);
});

test("AC6: mã của mục loại space không có → bỏ qua, không lỗi", () => {
  const base = baseSpaceMenu("DISCOVERY", false);
  const config = parseSpaceMenuConfig({ order: ["roadmap", "projects", "sprints", "feedback", "xyz"], hidden: ["discovery", "xyz"] });
  const menu = applySpaceMenuConfig(base, config);
  assert.deepEqual(labels(menu), ["Sprints", "Backlog", "Board", "Daily", "Timeline", "Releases", "Search", "Settings"]);
  assert.equal(arrangeSpaceMenu(base, config).some((t) => ["discovery", "roadmap", "projects"].includes(t.code)), false);
});

test("Space có bảng Feedback: ẩn theo mã discovery ẩn luôn mục Discovery (mở /feedback)", () => {
  const base = baseSpaceMenu("SCRUM", true);
  const menu = applySpaceMenuConfig(base, parseSpaceMenuConfig({ order: [], hidden: ["discovery"] }));
  assert.equal(menu.some((t) => t.suffix === "/feedback"), false);
});

test("parseSpaceMenuConfig: bỏ mã lạ, mã trùng, giá trị không phải mảng", () => {
  assert.deepEqual(parseSpaceMenuConfig({ order: ["search", "search", 1, "x"], hidden: "timeline" }), { order: ["search"], hidden: [] });
});

test("validateSpaceMenuConfigInput: hợp lệ → chuẩn hoá; mã lạ / ẩn Settings → lỗi", () => {
  assert.deepEqual(validateSpaceMenuConfigInput({ order: ["sprints", "settings", "sprints"], hidden: ["timeline"] }), {
    ok: true,
    config: { order: ["sprints"], hidden: ["timeline"] },
  });
  assert.deepEqual(validateSpaceMenuConfigInput({ order: ["abc"], hidden: [] }), { ok: false, error: SPACE_MENU_INVALID_CODE });
  assert.deepEqual(validateSpaceMenuConfigInput({ order: [], hidden: ["settings"] }), { ok: false, error: SPACE_MENU_SETTINGS_FIXED });
  assert.deepEqual(validateSpaceMenuConfigInput(null), { ok: false, error: SPACE_MENU_INVALID_CODE });
  assert.deepEqual(validateSpaceMenuConfigInput({ order: "x", hidden: [] }), { ok: false, error: SPACE_MENU_INVALID_CODE });
});
