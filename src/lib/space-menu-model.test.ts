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
  validateSpaceMenuConfigInput,
} from "./space-menu-model";

const labels = (items: { label: string }[]) => items.map((t) => t.label);
const suffixes = (items: { suffix: string }[]) => items.map((t) => t.suffix);

test("baseSpaceMenu: Scrum thường = menu như trước OGS-1 (không có Feedback)", () => {
  const base = baseSpaceMenu("SCRUM", false);
  assert.deepEqual(labels(base), ["Backlog", "Board", "Discovery", "Timeline", "Roadmap", "Projects", "Sprints", "Releases", "Search"]);
  assert.deepEqual(suffixes(base), ["", "/board", "/discovery", "/timeline", "/roadmap", "/projects", "/sprints", "/releases", "/search"]);
});

test("baseSpaceMenu: space có bảng Feedback → Discovery mở /feedback, không có mục Feedback riêng", () => {
  const base = baseSpaceMenu("SCRUM", true);
  assert.deepEqual(labels(base), ["Backlog", "Board", "Discovery", "Timeline", "Roadmap", "Projects", "Sprints", "Releases", "Search"]);
  assert.equal(base.find((t) => t.code === "discovery")?.suffix, "/feedback");
  assert.equal(base.some((t) => t.code === "feedback"), false);
});

test("baseSpaceMenu: space CRM = bộ tab CRM (không có Sprints / Releases / Discovery)", () => {
  const base = baseSpaceMenu("CRM", false);
  assert.deepEqual(labels(base), ["Backlog", "Việc", "Khách hàng", "Dự án", "Tình trạng KH", "Sheets", "Timeline", "Dashboard", "Search"]);
  assert.deepEqual(suffixes(base), ["", "/board", "/customers", "/projects", "/pipeline", "/sheets", "/timeline", "/dashboard", "/search"]);
  // OGS-131: tab Board của Clients tên "Việc" — bản dịch theo khoá riêng, không theo mã "board" (tên "Bảng" của space Scrum).
  assert.equal(base.find((t) => t.code === "board")?.labelKey, "work");
});

test("OGS-237: space CRM không còn tab Chiến dịch — cấu hình Menu cũ có campaigns vẫn mở bình thường, Cài đặt → Menu không hiện mục", () => {
  const base = baseSpaceMenu("CRM", false);
  assert.equal(base.some((t) => t.code === "campaigns"), false);
  const saved = parseSpaceMenuConfig({ order: ["customers", "campaigns", "board", "backlog"], hidden: ["campaigns", "timeline"] });
  assert.deepEqual(applySpaceMenuConfig(base, saved).map((t) => t.code), [
    "customers", "board", "backlog", "projects", "pipeline", "sheets", "dashboard", "search",
  ]);
  assert.equal(arrangeSpaceMenu(base, saved).some((t) => t.code === "campaigns"), false);
  // Lưu lại cấu hình cũ (có campaigns) không lỗi.
  assert.equal(validateSpaceMenuConfigInput({ order: ["campaigns"], hidden: ["campaigns"] }).ok, true);
});

test("OGS-282: mọi loại space không còn tab Khối lượng việc — cấu hình Menu cũ có workload vẫn mở bình thường, Cài đặt → Menu không hiện mục", () => {
  for (const [type, feedback] of [["SCRUM", false], ["SCRUM", true], ["DISCOVERY", false], ["CRM", false], ["HR_FIN", false]] as const) {
    const base = baseSpaceMenu(type, feedback);
    assert.equal(base.some((t) => t.code === "workload" || t.suffix === "/workload"), false, `${type} feedback=${feedback}`);
  }
  const base = baseSpaceMenu("SCRUM", false);
  // Cấu hình đã lưu bật / xếp workload (không ẩn) → đọc được, không lỗi, tab vẫn không hiện.
  const saved = parseSpaceMenuConfig({ order: ["workload", "board", "backlog"], hidden: ["timeline"] });
  assert.ok(saved);
  assert.deepEqual(applySpaceMenuConfig(base, saved).map((t) => t.code), [
    "board", "backlog", "discovery", "roadmap", "projects", "sprints", "releases", "search",
  ]);
  assert.equal(arrangeSpaceMenu(base, saved).some((t) => t.code === "workload"), false);
  // Lưu lại cấu hình cũ (có workload) không lỗi.
  assert.equal(validateSpaceMenuConfigInput({ order: ["workload", "board"], hidden: ["workload"] }).ok, true);
});

test("bộ tab CRM khớp bản đối chiếu CRM_DEFAULT_TABS trong space-tab-nav.tsx (menu app đọc bản đó)", () => {
  const src = readFileSync(join(process.cwd(), "src/components/spaces/space-tab-nav.tsx"), "utf8");
  const block = src.slice(src.indexOf("CRM: ["), src.indexOf("],", src.indexOf("CRM: [")));
  const pairs = [...block.matchAll(/label: "([^"]*)", suffix: "([^"]*)"/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(pairs, baseSpaceMenu("CRM", false).map((t) => [t.label, t.suffix]));
});

test("baseSpaceMenu: space HR & FIN = Việc · Phê duyệt (không Sprint / Release / Backlog / Pipeline — OGS-148)", () => {
  const base = baseSpaceMenu("HR_FIN", false);
  assert.deepEqual(base.map((t) => t.code), ["board", "approvals"]);
  assert.deepEqual(suffixes(base), ["/board", "/approvals"]);
  assert.equal(base.find((t) => t.code === "board")?.labelKey, "work");
  // Cấu hình menu cũ có mã Sprints / Backlog → bỏ qua, không hiện.
  assert.deepEqual(applySpaceMenuConfig(base, { order: ["sprints", "backlog", "approvals"], hidden: [] }).map((t) => t.code), ["approvals", "board"]);
});

test("baseSpaceMenu: space không phải Scrum → không có Discovery / Roadmap / Projects / Workload", () => {
  const base = baseSpaceMenu("DISCOVERY", false);
  assert.deepEqual(labels(base), ["Backlog", "Board", "Timeline", "Sprints", "Releases", "Search"]);
});

test("OGS-283: mọi loại space không còn tab Hằng ngày — cấu hình Menu cũ có daily vẫn mở bình thường, Cài đặt → Menu không hiện mục", () => {
  for (const [type, feedback] of [["SCRUM", false], ["SCRUM", true], ["DISCOVERY", false], ["CRM", false], ["HR_FIN", false]] as const) {
    const base = baseSpaceMenu(type, feedback);
    assert.equal(base.some((t) => t.code === "daily" || t.suffix === "/daily"), false, `${type} feedback=${feedback}`);
  }
  const base = baseSpaceMenu("SCRUM", false);
  // Cấu hình đã lưu xếp daily lên đầu (không ẩn) → đọc được, không lỗi, tab vẫn không hiện.
  const saved = parseSpaceMenuConfig({ order: ["daily", "board", "backlog"], hidden: [] });
  assert.ok(saved);
  assert.deepEqual(applySpaceMenuConfig(base, saved).map((t) => t.code), [
    "board", "backlog", "discovery", "timeline", "roadmap", "projects", "sprints", "releases", "search",
  ]);
  assert.equal(arrangeSpaceMenu(base, saved).some((t) => t.code === "daily"), false);
  // Lưu lại cấu hình cũ (có daily) không lỗi.
  assert.deepEqual(validateSpaceMenuConfigInput({ order: ["daily"], hidden: ["daily"] }), { ok: true, config: { order: ["daily"], hidden: ["daily"] } });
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
  // Board (OGS-35) chưa có trong cấu hình cũ → mục mới, hiện cuối (Workload, Daily đã ẩn — OGS-282, OGS-283).
  assert.deepEqual(labels(menu), ["Sprints", "Backlog", "Discovery", "Roadmap", "Projects", "Releases", "Search", "Board"]);
});

test("OGS-238: mọi loại space không còn tab Cài đặt", () => {
  for (const [type, feedback] of [["SCRUM", false], ["SCRUM", true], ["DISCOVERY", false], ["CRM", false], ["HR_FIN", false]] as const) {
    const base = baseSpaceMenu(type, feedback);
    assert.equal(base.some((t) => t.code === "settings" || t.suffix === "/settings"), false, `${type} feedback=${feedback}`);
  }
});

test("OGS-238 AC8: cấu hình Menu cũ còn mục Cài đặt (xếp đầu / ẩn) → đọc được, không lỗi, mục không hiện", () => {
  for (const type of ["SCRUM", "CRM", "HR_FIN"]) {
    const base = baseSpaceMenu(type, false);
    const config = parseSpaceMenuConfig({ order: ["settings", "search", "board"], hidden: ["settings"] });
    assert.ok(config);
    const menu = applySpaceMenuConfig(base, config);
    assert.equal(menu.some((t) => t.code === "settings"), false, type);
    assert.equal(arrangeSpaceMenu(base, config).some((t) => t.code === "settings"), false, type);
    assert.equal(menu.length, base.length, type);
  }
  // Lưu lại cấu hình cũ có mã settings (thứ tự / ẩn) → hợp lệ, mã bị bỏ.
  assert.deepEqual(validateSpaceMenuConfigInput({ order: ["settings", "board"], hidden: ["settings"] }), {
    ok: true,
    config: { order: ["board"], hidden: [] },
  });
});

test("Mục chưa có trong order → hiện, nằm cuối, giữ thứ tự mặc định giữa chúng", () => {
  const base = baseSpaceMenu("SCRUM", false);
  const menu = applySpaceMenuConfig(base, parseSpaceMenuConfig({ order: ["search", "releases"], hidden: [] }));
  assert.deepEqual(labels(menu), ["Search", "Releases", "Backlog", "Board", "Discovery", "Timeline", "Roadmap", "Projects", "Sprints"]);
});

test("AC6: mã của mục loại space không có → bỏ qua, không lỗi", () => {
  const base = baseSpaceMenu("DISCOVERY", false);
  const config = parseSpaceMenuConfig({ order: ["roadmap", "projects", "sprints", "feedback", "xyz"], hidden: ["discovery", "xyz"] });
  const menu = applySpaceMenuConfig(base, config);
  assert.deepEqual(labels(menu), ["Sprints", "Backlog", "Board", "Timeline", "Releases", "Search"]);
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

test("validateSpaceMenuConfigInput: hợp lệ → chuẩn hoá; mã lạ → lỗi", () => {
  assert.deepEqual(validateSpaceMenuConfigInput({ order: ["sprints", "settings", "sprints"], hidden: ["timeline"] }), {
    ok: true,
    config: { order: ["sprints"], hidden: ["timeline"] },
  });
  assert.deepEqual(validateSpaceMenuConfigInput({ order: ["abc"], hidden: [] }), { ok: false, error: SPACE_MENU_INVALID_CODE });
  assert.deepEqual(validateSpaceMenuConfigInput(null), { ok: false, error: SPACE_MENU_INVALID_CODE });
  assert.deepEqual(validateSpaceMenuConfigInput({ order: "x", hidden: [] }), { ok: false, error: SPACE_MENU_INVALID_CODE });
});
