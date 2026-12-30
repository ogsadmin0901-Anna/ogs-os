import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { RadarTodo } from "@/lib/ceo/radar-todo-model";
import { barRatio, progressWidth, radarGrowth, radarRiskRows, sharePct } from "@/components/ceo/radar/radar-tab2-model";

// OGS-363: Tab 2 «CEO Radar» dựng lại theo mockup — chỉ giao diện, số giữ như OGS-339.

test("banner «Cần tăng trưởng» = Target kỳ − Doanh thu ghi nhận; đạt / vượt → đã đạt; thiếu Target → chưa có dữ liệu", () => {
  assert.deepEqual(radarGrowth(1_000_000, { kind: "value", value: 400_000 }), { kind: "need", amount: 600_000 });
  assert.deepEqual(radarGrowth(1_000_000, { kind: "value", value: 1_000_000 }), { kind: "reached" });
  assert.deepEqual(radarGrowth(1_000_000, { kind: "value", value: 1_200_000 }), { kind: "reached" });
  assert.deepEqual(radarGrowth(null, { kind: "value", value: 5 }), { kind: "noData" });
  assert.deepEqual(radarGrowth(0, { kind: "value", value: 5 }), { kind: "noData" });
  assert.deepEqual(radarGrowth(1_000, { kind: "missing" }), { kind: "noData" });
  assert.deepEqual(radarGrowth(1_000, { kind: "error" }), { kind: "error" });
});

test("thanh tiến độ: kẹp 0–100, không có số → null (thanh trống, không hiện 0%)", () => {
  assert.equal(progressWidth(67.8), 67.8);
  assert.equal(progressWidth(130), 100);
  assert.equal(progressWidth(-5), 0);
  assert.equal(progressWidth(null), null);
  assert.equal(progressWidth(Number.NaN), null);
  assert.equal(sharePct(3, 12), 25);
  assert.equal(sharePct(3, 0), null);
  assert.equal(sharePct(3, null), null);
});

test("cột biểu đồ: tháng chưa có số (0 / null) → cột trống, không vẽ 0", () => {
  assert.equal(barRatio(0, 100), 0);
  assert.equal(barRatio(null, 100), 0);
  assert.equal(barRatio(50, 100), 0.5);
  assert.equal(barRatio(50, 0), 0);
});

test("Việc cần CEO xử lý: cảnh báo mức Cao (chấm đỏ) lên đầu, rồi chờ duyệt, rồi cảnh báo khác (chấm vàng)", () => {
  const todo: RadarTodo = {
    approvals: { count: 1, items: [{ id: "p1", kind: "SPEND" as never, title: "Duyệt chi", code: null, href: null }] },
    alerts: {
      count: 2,
      items: [
        { key: "a1", type: "OVERDUE_TASK" as never, severity: "HIGH", title: "Việc trễ", href: "/x" },
        { key: "a2", type: "OVERDUE_TASK" as never, severity: "MEDIUM", title: "Hạn gần", href: "/y" },
      ],
    },
    empty: false,
  };
  const rows = radarRiskRows(todo);
  assert.deepEqual(
    rows.map((r) => [r.key, r.danger]),
    [
      ["alert:a1", true],
      ["approval:p1", false],
      ["alert:a2", false],
    ],
  );
  assert.deepEqual(radarRiskRows({ approvals: null, alerts: null, empty: false }), []);
});

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

test("AC1: thứ tự khối Tab 2 đúng mockup — đầu trang, banner, 4 thẻ số, (Doanh thu so với mục tiêu | Client mix), (Thu tiền | Việc cần CEO), ô dẫn Tab 1, khối OS", () => {
  const page = read("src/app/(dashboard)/ceo/page.tsx");
  const radarAt = page.indexOf('if (tab === "radar")');
  const radarBlock = page.slice(radarAt, page.indexOf("\n  }\n", radarAt));
  // OGS-380: đầu trang = phần đầu chung của 7 tab (hero(...) → CeoTabHero), ngoài khung `.ceo-mock`; hộp Chờ CEO duyệt đã bỏ.
  const order = ['hero("radar"', '<div className="ceo-mock ceo-radar">', "<CeoRadarTab"].map((s) => radarBlock.indexOf(s));
  assert.ok(order.every((i, k) => i > 0 && (k === 0 || i > order[k - 1])), `page: ${order}`);
  assert.doesNotMatch(radarBlock, /CeoApprovalsBox|toolbar=/);

  const view = read("src/components/ceo/radar/radar-view.tsx");
  const screen = view.slice(view.indexOf("export function RadarScreen"));
  const blocks = ["<RadarBanner", "<RadarKpis", "<RadarRevenueCard", "<RadarTierCard", "<RadarCollectionCard", "<RadarRiskCard", "<RadarGoalsLink", "<RadarDetails"];
  const at = blocks.map((b) => screen.indexOf(b));
  assert.ok(at.every((i, k) => i > 0 && (k === 0 || i > at[k - 1])), `radar-view: ${blocks.map((b, k) => `${b}@${at[k]}`).join(" ")}`);
});

test("AC4: Tab 2 không còn số rút gọn «tr» / «tỷ» (không dùng compact / moneyCompact)", () => {
  for (const f of ["radar-view.tsx", "radar-blocks.tsx", "radar-header.tsx", "ceo-radar-tab.tsx"]) {
    const src = read(`src/components/ceo/radar/${f}`);
    assert.doesNotMatch(src, /\.compact\b|moneyCompact|formatAxis/, f);
  }
});

test("AC3: CSS theo mockup — chung ở ceo-mockup.css (.ceo-mock), riêng Tab 2 ở radar-tab2.css (.ceo-radar)", () => {
  const common = read("src/components/ceo/radar/ceo-mockup.css");
  for (const s of [".ceo-mock .cp-banner", ".ceo-mock .cp-kpis", ".ceo-mock .cp-kpi", ".ceo-mock .cp-details", "@media (max-width: 1100px)", "@media (max-width: 700px)"]) {
    assert.ok(common.includes(s), s);
  }
  // OGS-380: phần đầu là component chung (ceo-tab-hero.tsx) — CSS .cp-hero / .cp-period riêng đã bỏ.
  assert.doesNotMatch(common, /\.cp-hero|\.cp-period/);
  const tab2 = read("src/components/ceo/radar/radar-tab2.css");
  for (const s of ["grid-template-columns: minmax(0, 1.7fr) minmax(280px, 1fr)", "grid-template-columns: 49px minmax(0, 1fr) 78px", ".ceo-radar .cp-risk .cp-dot.cp-danger", ".ceo-radar .cp-track i"]) {
    assert.ok(tab2.includes(s), s);
  }
  const blocks = read("src/components/ceo/radar/radar-blocks.tsx");
  assert.ok(blocks.includes('"#bcd0b6"') && blocks.includes('"#39775a"'), "cột đôi Target #bcd0b6 / Actual #39775a");
});
