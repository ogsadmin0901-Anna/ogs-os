// node:test — chạy: npx tsx --test src/lib/ceo/ceo-alerts-model.test.ts
// Tab "AI-Powered Management" (OGS-192): mức theo tỷ số ngưỡng, đọc ngưỡng, bộ tính cảnh báo 4 loại, Đã xem / hiện lại khi mức tăng,
// số đếm (Khách hàng, Nhân sự "Chưa có nguồn" — OGS-243), chữ thẻ có / không số tiền, nội dung điền sẵn của form Tạo việc (Không gian +
// Người làm gợi ý — OGS-243).
import { test } from "node:test";
import assert from "node:assert/strict";
import { testTranslator } from "@/i18n/test-translator";
import {
  CEO_ALERT_GROUPS,
  CEO_ALERT_GROUP_AREA,
  DEFAULT_CEO_ALERT_THRESHOLDS,
  SEVERITY_HIGH_RATIO,
  SEVERITY_MEDIUM_RATIO,
  alertTaskDraft,
  alertText,
  buildCeoAlerts,
  countAlerts,
  elapsedFractionOf,
  isAlertSeen,
  isCeoAlertKey,
  parseCeoAlertThresholds,
  personTasksHref,
  severityOfRatio,
  sourcesOf,
  thresholdsOf,
  viewRowsFor,
  vnClock,
  type CeoAlertFacts,
  type CeoAlertThresholds,
} from "./ceo-alerts-model";

const t = testTranslator("components.ceo.aiAlerts");
// 23/12/2026 10:00 giờ VN.
const NOW = new Date("2026-12-23T03:00:00.000Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000);
const EMPTY: CeoAlertFacts = { approvals: [], latePeople: [], invoices: [], budgets: [] };
const TH: CeoAlertThresholds = { ...DEFAULT_CEO_ALERT_THRESHOLDS };

test("mức: < 1,5 lần Thấp · 1,5 – < 2 Trung bình · ≥ 2 Cao (mốc là hằng số)", () => {
  assert.equal(SEVERITY_MEDIUM_RATIO, 1.5);
  assert.equal(SEVERITY_HIGH_RATIO, 2);
  assert.equal(severityOfRatio(1.01), "LOW");
  assert.equal(severityOfRatio(1.49), "LOW");
  assert.equal(severityOfRatio(1.5), "MEDIUM");
  assert.equal(severityOfRatio(1.99), "MEDIUM");
  assert.equal(severityOfRatio(2), "HIGH");
  assert.equal(severityOfRatio(Number.POSITIVE_INFINITY), "HIGH");
});

test("ngưỡng: mặc định 24 / 15 / 30 / 30; số nguyên dương, có trần; thiếu dòng DB → mặc định", () => {
  assert.deepEqual(DEFAULT_CEO_ALERT_THRESHOLDS, { approvalWaitHours: 24, invoiceOverdueDays: 15, cirPercent: 30, lateRatePercent: 30 });
  assert.deepEqual(thresholdsOf(null), DEFAULT_CEO_ALERT_THRESHOLDS);
  assert.deepEqual(thresholdsOf({ approvalWaitHours: 12, invoiceOverdueDays: 5, cirPercent: 40, lateRatePercent: 50 }), {
    approvalWaitHours: 12,
    invoiceOverdueDays: 5,
    cirPercent: 40,
    lateRatePercent: 50,
  });
  const ok = parseCeoAlertThresholds({ approvalWaitHours: "48", invoiceOverdueDays: 5, cirPercent: 30, lateRatePercent: 100 });
  assert.deepEqual(ok, { ok: true, value: { approvalWaitHours: 48, invoiceOverdueDays: 5, cirPercent: 30, lateRatePercent: 100 } });
  for (const bad of [0, -1, 1.5, "abc", "", null, undefined]) {
    const r = parseCeoAlertThresholds({ ...DEFAULT_CEO_ALERT_THRESHOLDS, invoiceOverdueDays: bad });
    assert.equal(r.ok, false, String(bad));
    if (!r.ok) assert.equal(r.field, "invoiceOverdueDays");
  }
  const over = parseCeoAlertThresholds({ ...DEFAULT_CEO_ALERT_THRESHOLDS, lateRatePercent: 101 });
  assert.equal(over.ok, false);
  if (!over.ok) assert.equal(over.error, "Ngưỡng cảnh báo phải là số nguyên dương, tối đa 100");
});

test("chờ CEO duyệt: gom 1 thẻ gồm việc / báo giá / phụ lục / ngân sách chờ > ngưỡng giờ; mức theo giờ / ngưỡng", () => {
  const alerts = buildCeoAlerts(
    {
      ...EMPTY,
      approvals: [
        { kind: "task", id: "t1", title: "Duyệt kế hoạch Q1", code: "OPS-1", submittedAt: hoursAgo(30), href: "/spaces/s/work-items/t1" },
        { kind: "quote", id: "q1", title: "Khách Mẫu A · Nhãn A", code: "v2", submittedAt: hoursAgo(50), href: "/q1" },
        { kind: "annex", id: "a1", title: "CUS001 · Nhãn B", code: "PL-01", submittedAt: hoursAgo(37), href: "/finance/annexes/a1" },
        { kind: "budget", id: "b1", title: "Ngân sách tháng 1", code: "2027-01", submittedAt: hoursAgo(10), href: "/b1" },
        { kind: "plan", id: "p1", title: "Không rõ giờ", code: null, submittedAt: null, href: null },
      ],
    },
    TH,
    NOW,
  );
  assert.equal(alerts.length, 1);
  const a = alerts[0];
  assert.equal(a.key, "APPROVAL_WAIT");
  assert.equal(a.group, "project");
  assert.deepEqual(
    a.records.map((r) => [r.sourceType, r.sourceId, r.severity]),
    [
      ["quote", "q1", "HIGH"],
      ["annex", "a1", "MEDIUM"],
      ["task", "t1", "LOW"],
    ],
  );
  assert.equal(a.severity, "HIGH");
  // OGS-380: hộp Chờ CEO duyệt đã bỏ → mở «Chờ tôi duyệt» (Hộp xử lý của trang Công việc, lọc Chờ duyệt).
  assert.equal(a.href, "/calendar?view=tasks&section=approvals", "nhiều mục → danh sách Chờ tôi duyệt");
  const text = alertText(a, { t, locale: "vi", showMoney: true });
  assert.equal(text.title, "3 mục chờ CEO duyệt quá 24 giờ");
  assert.deepEqual(text.lines, [
    "Báo giá · Khách Mẫu A · Nhãn A (v2): chờ 50 giờ",
    "Phụ lục · CUS001 · Nhãn B (PL-01): chờ 37 giờ",
    "Việc · Duyệt kế hoạch Q1 (OPS-1): chờ 30 giờ",
  ]);
  assert.equal(text.suggestion, "Duyệt hoặc trả sửa 3 mục này trong hôm nay; mục chờ lâu nhất đã 50 giờ.");

  // 1 mục → mở thẳng mục đó (AC1).
  const one = buildCeoAlerts({ ...EMPTY, approvals: [{ kind: "task", id: "t1", title: "X", code: null, submittedAt: hoursAgo(25), href: "/t1" }] }, TH, NOW);
  assert.equal(one[0].href, "/t1");
  // Đúng bằng ngưỡng → chưa báo; người xem không có hàng chờ (null) → không có thẻ.
  assert.equal(buildCeoAlerts({ ...EMPTY, approvals: [{ kind: "task", id: "t", title: "X", code: null, submittedAt: hoursAgo(24), href: null }] }, TH, NOW).length, 0);
  assert.equal(buildCeoAlerts({ ...EMPTY, approvals: null }, TH, NOW).length, 0);
});

test("trễ hạn: 1 thẻ / người, tỷ lệ ≥ ngưỡng; người không có việc có hạn trong tháng không tính", () => {
  const alerts = buildCeoAlerts(
    {
      ...EMPTY,
      latePeople: [
        { userId: "u1", name: "An", total: 10, late: 3, openCount: 4 },
        { userId: "u2", name: "Bình", total: 5, late: 4, openCount: 7 },
        { userId: "u3", name: "Chi", total: 10, late: 2, openCount: 1 },
        { userId: "u4", name: "Dũng", total: 0, late: 0, openCount: 9 },
      ],
    },
    TH,
    NOW,
  );
  assert.deepEqual(
    alerts.map((a) => [a.key, a.severity]),
    [
      ["LATE_RATE:u2", "HIGH"],
      ["LATE_RATE:u1", "LOW"],
    ],
  );
  assert.deepEqual(alerts[0].records, [{ sourceType: "user_month", sourceId: "u2:2026-12", severity: "HIGH" }]);
  assert.equal(alerts[0].href, personTasksHref("u2"));
  assert.match(alerts[0].href, /^\/all-work\?assignee=u2&status=/);
  const top = alertText(alerts[0], { t, locale: "vi", showMoney: false });
  assert.equal(top.title, "Bình trễ hạn 80% số việc trong tháng");
  assert.deepEqual(top.lines, ["Tỷ lệ trễ hạn 80%, cao nhất nhóm. Đang giữ 7 việc mở.", "4/5 việc có hạn trong tháng 12/2026 bị trễ."]);
  assert.equal(alertText(alerts[1], { t, locale: "vi", showMoney: false }).lines[0], "Tỷ lệ trễ hạn 30%. Đang giữ 4 việc mở.");
});

const invoice = (id: string, daysAgo: number, outstanding = 10_000_000) => {
  const d = new Date(Date.UTC(2026, 11, 23 - daysAgo));
  return { id, code: `INV-${id}`, customerName: `Khách ${id}`, dueYmd: d.toISOString().slice(0, 10), outstanding };
};

test("AC5: hóa đơn quá hạn > ngưỡng ngày; hạ ngưỡng 15 → 5 thì thêm hóa đơn quá hạn 6–15 ngày", () => {
  const invoices = [invoice("a", 40), invoice("b", 16), invoice("c", 15), invoice("d", 6), invoice("e", 5), invoice("f", 30, 0)];
  const at15 = buildCeoAlerts({ ...EMPTY, invoices }, TH, NOW);
  assert.deepEqual(at15[0].records.map((r) => [r.sourceId, r.severity]), [
    ["a", "HIGH"],
    ["b", "LOW"],
  ]);
  const at5 = buildCeoAlerts({ ...EMPTY, invoices }, { ...TH, invoiceOverdueDays: 5 }, NOW);
  assert.deepEqual(at5[0].records.map((r) => r.sourceId), ["a", "b", "c", "d"]);
  assert.equal(at5[0].href, "/finance?tab=revenue&sub=invoices&status=OVERDUE&from=2000-01-01&to=2026-12-23");
  const one = buildCeoAlerts({ ...EMPTY, invoices: [invoice("x y", 20)] }, TH, NOW);
  assert.equal(one[0].href, "/finance/invoices/x%20y");
});

test("AC6: thiếu finance.view → mô tả hóa đơn không có số tiền, vẫn có số ngày", () => {
  const [a] = buildCeoAlerts({ ...EMPTY, invoices: [invoice("a", 40, 12_500_000), invoice("b", 20, 1_000_000)] }, TH, NOW);
  const withMoney = alertText(a, { t, locale: "vi", showMoney: true });
  assert.equal(withMoney.title, "2 hóa đơn quá hạn thu hơn 15 ngày");
  assert.equal(withMoney.lines[0], "Khách a · INV-a: 12.500.000 ₫, quá hạn 40 ngày");
  assert.match(withMoney.suggestion, /13\.500\.000 ₫/);
  const noMoney = alertText(a, { t, locale: "vi", showMoney: false });
  assert.deepEqual(noMoney.lines, ["Khách a · INV-a: quá hạn 40 ngày", "Khách b · INV-b: quá hạn 20 ngày"]);
  for (const s of [...noMoney.lines, noMoney.suggestion, noMoney.title]) assert.doesNotMatch(s, /₫|\d{1,3}\.\d{3}/);
});

test("ngân sách: % đã dùng > % thời gian đã qua của kỳ; mức = tỷ số hai %; chỉ kỳ đang chạy", () => {
  // 23/12 10:00 VN → đã qua (22 ngày + 10 giờ) / 31 ngày ≈ 72,3%.
  const elapsed = elapsedFractionOf("2026-12", NOW);
  assert.ok(Math.abs(elapsed - (22 * 24 + 10) / (31 * 24)) < 1e-9);
  const budgets = [
    { id: "b1", title: "PRJ001 Dự án A", customerName: "Khách A", period: "2026-12", amountLimit: 100_000_000, spent: 90_000_000, href: "/c/a" },
    { id: "b2", title: "PRJ002 Dự án B", customerName: null, period: "2026-12", amountLimit: 100_000_000, spent: 50_000_000, href: "/c/b" },
    { id: "b3", title: "PRJ003 tháng trước", customerName: null, period: "2026-11", amountLimit: 100, spent: 100, href: null },
  ];
  const [a] = buildCeoAlerts({ ...EMPTY, budgets }, TH, NOW);
  assert.equal(a.key, "BUDGET_BURN");
  assert.deepEqual(a.records, [{ sourceType: "budget", sourceId: "b1", severity: "LOW" }]);
  assert.equal(a.href, "/c/a", "1 ngân sách → mở thẳng");
  const money = alertText(a, { t, locale: "vi", showMoney: true });
  assert.equal(money.title, "1 ngân sách chi nhanh hơn kế hoạch");
  assert.match(money.lines[0], /^PRJ001 Dự án A · Khách A: Đã chi 90\.000\.000 ₫ trên 100\.000\.000 ₫, còn 8 ngày\. Tốc độ chi hiện tại sẽ vượt mức khoảng 24\.\d{3}\.000 ₫\.$/);
  const plain = alertText(a, { t, locale: "vi", showMoney: false });
  assert.equal(plain.lines[0], "PRJ001 Dự án A · Khách A: đã dùng 90% hạn mức khi kỳ mới qua 72% thời gian, còn 8 ngày.");
  // Dùng ≥ 2 lần tốc độ → Cao; nhiều ngân sách → danh sách thẻ Ngân sách của tab Điều hành.
  const early = new Date("2026-12-05T03:00:00.000Z");
  const both = buildCeoAlerts({ ...EMPTY, budgets }, TH, early);
  assert.equal(both[0].severity, "HIGH");
  assert.equal(both[0].href, "/ceo?tab=cash&card=budget");
});

test("AC3: Đã xem ẩn thẻ; mức tăng hoặc có bản ghi mới thì hiện lại", () => {
  const facts = (days: number[]): CeoAlertFacts => ({ ...EMPTY, invoices: days.map((d, i) => invoice(`i${i}`, d)) });
  const [first] = buildCeoAlerts(facts([20]), TH, NOW);
  assert.equal(first.severity, "LOW");
  assert.equal(isAlertSeen(first, []), false);
  const views = viewRowsFor(first);
  assert.deepEqual(views, [{ alertType: "INVOICE_OVERDUE", sourceType: "invoice", sourceId: "i0", severityAtView: "LOW" }]);
  assert.equal(isAlertSeen(first, views), true);
  // Cùng bản ghi, mức lên Trung bình → hiện lại.
  const [higher] = buildCeoAlerts(facts([25]), TH, NOW);
  assert.equal(higher.severity, "MEDIUM");
  assert.equal(isAlertSeen(higher, views), false);
  // Thêm 1 hóa đơn mới → thẻ hiện lại.
  const [more] = buildCeoAlerts(facts([20, 16]), TH, NOW);
  assert.equal(isAlertSeen(more, views), false);
  // Mức giảm → vẫn ẩn. Dòng xem của loại khác không tính.
  const seenHigh = [{ ...views[0], severityAtView: "HIGH" }];
  assert.equal(isAlertSeen(higher, seenHigh), true);
  assert.equal(isAlertSeen(first, [{ ...views[0], alertType: "BUDGET_BURN" }]), false);
});

test("AC4 / OGS-243: 4 nhóm Tài chính · Khách hàng · Nhân sự · OS; Khách hàng + Nhân sự luôn 'Chưa có nguồn' (null, không phải 0)", () => {
  const sources = sourcesOf(EMPTY);
  assert.deepEqual(sources, { finance: true, commerce: false, people: false, project: true });
  assert.deepEqual([...CEO_ALERT_GROUPS], ["finance", "commerce", "people", "project"]);
  const counts = countAlerts(
    [
      { group: "finance", severity: "HIGH" },
      { group: "project", severity: "LOW" },
      { group: "project", severity: "HIGH" },
    ],
    sources,
  );
  assert.deepEqual(counts, { all: 3, high: 2, byGroup: { finance: 1, commerce: null, people: null, project: 2 } });
  assert.deepEqual(countAlerts([], sources).byGroup, { finance: 0, commerce: null, people: null, project: 0 });
  assert.deepEqual(sourcesOf({ approvals: null, latePeople: null, invoices: null, budgets: null }), {
    finance: false,
    commerce: false,
    people: false,
    project: false,
  });
});

test("xếp thẻ: Cao trước, rồi Tài chính → Khách hàng → Nhân sự → OS", () => {
  const alerts = buildCeoAlerts(
    {
      approvals: [{ kind: "task", id: "t", title: "X", code: null, submittedAt: hoursAgo(100), href: null }],
      latePeople: [{ userId: "u", name: "A", total: 10, late: 3, openCount: 0 }],
      invoices: [invoice("a", 16)],
      budgets: [],
    },
    TH,
    NOW,
  );
  assert.deepEqual(alerts.map((a) => a.key), ["APPROVAL_WAIT", "INVOICE_OVERDUE", "LATE_RATE:u"]);
});

test("mô tả dài: tối đa 5 dòng + 'và n mục khác'", () => {
  const [a] = buildCeoAlerts({ ...EMPTY, invoices: [20, 21, 22, 23, 24, 25, 26].map((d, i) => invoice(`k${i}`, d)) }, TH, NOW);
  const text = alertText(a, { t, locale: "vi", showMoney: false });
  assert.equal(text.lines.length, 6);
  assert.equal(text.lines[5], "và 2 mục khác");
});

test("AC2 / OGS-243: nội dung điền sẵn của form Tạo việc — tiêu đề, mô tả có đề xuất + link chữ 'Mở bản ghi gốc', chữ được thoát HTML", () => {
  const draft = alertTaskDraft(
    { title: "2 hóa đơn quá hạn", lines: ["Khách <A> & B"], suggestion: "Gọi nhắc" },
    { href: "/finance?a=1&b=2", group: "finance", assigneeHint: "u9" },
    t,
  );
  assert.equal(draft.title, "2 hóa đơn quá hạn");
  assert.equal(
    draft.description,
    '<ul><li>Khách &lt;A&gt; &amp; B</li></ul><p><strong>AI đề xuất:</strong> Gọi nhắc</p><p><a href="/finance?a=1&amp;b=2">Mở bản ghi gốc</a></p>',
  );
  assert.ok(!draft.description.includes(">/finance"), "không hiện đường dẫn thô");
  assert.equal(draft.area, "FINANCE");
  assert.equal(draft.assigneeId, "u9");
});

test("OGS-243: Không gian chọn sẵn theo nhóm cảnh báo (OS → OS, Tài chính → Tài chính, Khách hàng → Khách hàng, Nhân sự → Nhân sự)", () => {
  assert.deepEqual(CEO_ALERT_GROUP_AREA, { finance: "FINANCE", commerce: "CLIENTS", people: "PEOPLE", project: "INTERNAL" });
  const text = { title: "x", lines: [], suggestion: "y" };
  assert.equal(alertTaskDraft(text, { href: "/a", group: "project", assigneeHint: null }, t).area, "INTERNAL");
  assert.equal(alertTaskDraft(text, { href: "/a", group: "project", assigneeHint: null }, t).assigneeId, null);
});

test("OGS-243: Người làm gợi ý — thẻ theo người → chính người đó; thẻ gom → người tạo / trình bản ghi đứng đầu có người; không có → trống", () => {
  const alerts = buildCeoAlerts(
    {
      approvals: [
        { kind: "task", id: "t1", title: "A", code: null, submittedAt: hoursAgo(30), href: null, ownerId: "sub1" },
        { kind: "task", id: "t2", title: "B", code: null, submittedAt: hoursAgo(100), href: null, ownerId: null },
      ],
      latePeople: [{ userId: "late1", name: "An", total: 4, late: 4, openCount: 2 }],
      invoices: [
        { ...invoice("i1", 40), ownerId: "fin1" },
        { ...invoice("i2", 20), ownerId: "fin2" },
      ],
      budgets: [],
    },
    TH,
    NOW,
  );
  const hint = Object.fromEntries(alerts.map((a) => [a.key, a.assigneeHint]));
  assert.equal(hint["LATE_RATE:late1"], "late1");
  // t2 chờ lâu hơn (đứng đầu) nhưng không rõ người trình → lấy người kế tiếp có người.
  assert.equal(hint.APPROVAL_WAIT, "sub1");
  // Hóa đơn quá hạn lâu nhất đứng đầu.
  assert.equal(hint.INVOICE_OVERDUE, "fin1");
  const none = buildCeoAlerts({ ...EMPTY, invoices: [invoice("i3", 40)] }, TH, NOW);
  assert.equal(none[0].assigneeHint, null);
});

test("khoá thẻ hợp lệ; giờ cập nhật theo giờ VN", () => {
  for (const k of ["APPROVAL_WAIT", "INVOICE_OVERDUE", "BUDGET_BURN", "LATE_RATE:abc123"]) assert.ok(isCeoAlertKey(k), k);
  for (const k of ["", "LATE_RATE:", "LATE_RATE:a b", "OTHER", 1, null]) assert.equal(isCeoAlertKey(k), false, String(k));
  assert.equal(vnClock(NOW), "10:00");
});
