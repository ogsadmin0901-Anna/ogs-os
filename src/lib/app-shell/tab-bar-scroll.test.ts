// node:test — chạy: npx tsx --test src/lib/app-shell/tab-bar-scroll.test.ts
// OGS-227: mọi thanh tab / hàng chip 1 hàng dùng khung chung ScrollTabsNav — 1 hàng, chỉ vuốt ngang (không trôi lên xuống, không cuộn
// chéo), tab đang chọn tự vào giữa. Test đọc mã nguồn: thanh tab mới phải đi qua component chung, không tự dựng khung cuộn riêng.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

test("class os-tab-scroll: không xuống dòng, cuộn ngang, ẩn cuộn dọc, touch-action pan-x, chặn cuộn tràn ngang", () => {
  const css = read("src/app/globals.css");
  const block = css.match(/\.os-tab-scroll\s*\{([^}]*)\}/)?.[1] ?? "";
  for (const rule of ["flex-wrap: nowrap", "overflow-x: auto", "overflow-y: hidden", "touch-action: pan-x", "overscroll-behavior-x: contain"]) {
    assert.ok(block.includes(rule), rule);
  }
});

test("ScrollTabsNav gắn os-tab-scroll (trừ chế độ fit), tự đưa tab đang chọn vào giữa, không dùng scrollIntoView", () => {
  const src = read("src/components/os/scroll-tabs-nav.tsx");
  assert.match(src, /!fit && \["os-tab-scroll os-no-scrollbar", fade\]/);
  assert.match(src, /aria-current="page"/);
  assert.match(src, /aria-selected="true"/);
  assert.match(src, /aria-pressed="true"/);
  assert.match(src, /nav\.scrollLeft = /);
  assert.doesNotMatch(src, /scrollIntoView\(/);
});

test("mọi thanh tab / hàng chip trong phạm vi dùng ScrollTabsNav", () => {
  const files = [
    "src/components/os/os-ui.tsx",
    "src/components/calendar/work-week/calendar-view-tabs.tsx",
    "src/components/my-tasks/my-work-sections.tsx",
    "src/components/spaces/space-tab-nav.tsx",
    "src/components/spaces/intake/work-item-intake-header.tsx",
    "src/components/finance/finance-frame.tsx",
    "src/components/hr/hr-catalog.tsx",
    "src/components/ceo/ceo-ai-alerts-view.tsx",
    "src/components/agents/agents-tabs.tsx",
    "src/components/hr/hr-ui.tsx",
    "src/components/settings/settings-tab-bar.tsx",
    "src/components/sales/customer/customer-tab-bar.tsx",
    "src/components/notifications/notification-group-filter.tsx",
    "src/components/company-hub/hub-ui.tsx",
    "src/components/goals/goal-detail-view.tsx",
    "src/components/projects/project-detail-view.tsx",
  ];
  for (const rel of files) {
    const src = read(rel);
    assert.match(src, /<ScrollTabsNav\b/, rel);
    // Không còn khung tab tự dựng: OS_TAB_BAR_CLASS chỉ gắn lên ScrollTabsNav.
    for (const m of src.matchAll(/<(\w+)[^>]*OS_TAB_BAR_CLASS/g)) assert.equal(m[1], "ScrollTabsNav", `${rel}: <${m[1]}>`);
  }
});

test("thanh tab Khách hàng giữ chế độ tự co giãn trên desktop (fit)", () => {
  const src = read("src/components/sales/customer/customer-tab-bar.tsx");
  assert.match(src, /<ScrollTabsNav as="div" ref=\{listRef\} activeKey=\{current\} fit=\{fit != null\}/);
  assert.match(src, /DESKTOP_QUERY = "\(min-width: 1024px\)"/);
});

test("hàng chip Thông báo không còn xuống dòng", () => {
  const src = read("src/components/notifications/notification-group-filter.tsx");
  assert.doesNotMatch(src, /flex-wrap/);
});
