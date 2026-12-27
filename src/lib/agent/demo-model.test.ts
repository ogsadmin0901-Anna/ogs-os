import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEMO_PENDING_MAX_AGE_DAYS,
  DEMO_SUMMARY_MAX,
  DEMO_VIDEO_MAX_AGE_HOURS,
  buildDemoMessage,
  demoChannelLabel,
  demoMessagePrefix,
  previousDemoMatchers,
  demoReplacedComment,
  demoReplacedLine,
  demoVideoMaxAgeMs,
  isDemoPendingExpired,
  isDemoRouteKind,
  parseDemoRequest,
  pickDemoRoute,
  type DemoRouteRow,
} from "./demo-model";

const row = (kind: string, refKey: string, channelId: string, channelType = "PUBLIC"): DemoRouteRow => ({
  kind,
  refKey,
  channelId,
  channelName: `Group ${channelId}`,
  channelType,
});

const ROUTES: DemoRouteRow[] = [
  row("product", "p-crm", "c-crm"),
  row("product", "p-score", "c-score"),
  row("repo", "arena-qms", "c-os"),
  row("default", "*", "c-dev"),
];

test("pickDemoRoute: sản phẩm của việc thắng repo và mặc định", () => {
  const hit = pickDemoRoute({ productIds: ["p-crm"], repoKeys: ["arena-qms"] }, ROUTES);
  assert.deepEqual(hit, { channelId: "c-crm", channelName: "Group c-crm", matchedBy: "product", refKey: "p-crm" });
});

test("pickDemoRoute: việc không có sản phẩm → sản phẩm của Epic cha (thứ tự productIds)", () => {
  const hit = pickDemoRoute({ productIds: [null, "p-score", "p-crm"], repoKeys: [] }, ROUTES);
  assert.equal(hit?.channelId, "c-score");
});

test("pickDemoRoute: sản phẩm không có dòng ghép → repo", () => {
  const hit = pickDemoRoute({ productIds: ["p-other"], repoKeys: ["arena-be", "arena-qms"] }, ROUTES);
  assert.equal(hit?.channelId, "c-os");
  assert.equal(hit?.matchedBy, "repo");
});

test("pickDemoRoute: không khớp sản phẩm / repo → mặc định", () => {
  const hit = pickDemoRoute({ productIds: [], repoKeys: ["arena-be"] }, ROUTES);
  assert.equal(hit?.channelId, "c-dev");
  assert.equal(hit?.matchedBy, "default");
});

test("pickDemoRoute: không có cả mặc định → null", () => {
  assert.equal(pickDemoRoute({ productIds: ["x"], repoKeys: ["y"] }, ROUTES.slice(0, 3)), null);
});

test("pickDemoRoute: dòng trỏ tới DM bị bỏ qua", () => {
  const rows = [row("product", "p-crm", "c-dm", "DM"), row("default", "*", "c-dev")];
  assert.equal(pickDemoRoute({ productIds: ["p-crm"], repoKeys: [] }, rows)?.channelId, "c-dev");
});

test("pickDemoRoute: kênh không tên vẫn có nhãn", () => {
  const rows = [{ ...row("default", "*", "c-x"), channelName: null }];
  assert.equal(pickDemoRoute({ productIds: [], repoKeys: [] }, rows)?.channelName, "(không tên)");
});

test("parseDemoRequest: hợp lệ, gọn khoảng trắng + dòng trống", () => {
  const parsed = parseDemoRequest({ attachmentId: " att1 ", summary: "  Tạo đơn nhanh.\r\n\r\n\n  Lọc theo ngày.  " });
  assert.deepEqual(parsed, { ok: true, value: { attachmentId: "att1", summary: "Tạo đơn nhanh.\nLọc theo ngày.", defer: false } });
});

test("parseDemoRequest: summary bỏ trống được", () => {
  assert.deepEqual(parseDemoRequest({ attachmentId: "a" }), { ok: true, value: { attachmentId: "a", summary: "", defer: false } });
});

test("parseDemoRequest: thiếu attachmentId / sai kiểu / quá dài", () => {
  assert.equal(parseDemoRequest({}).ok, false);
  assert.equal(parseDemoRequest(null).ok, false);
  assert.equal(parseDemoRequest([]).ok, false);
  assert.equal(parseDemoRequest({ attachmentId: 12 }).ok, false);
  assert.equal(parseDemoRequest({ attachmentId: "a", summary: 5 }).ok, false);
  assert.equal(parseDemoRequest({ attachmentId: "a", summary: "x".repeat(DEMO_SUMMARY_MAX + 1) }).ok, false);
  assert.equal(parseDemoRequest({ attachmentId: "a", summary: "x".repeat(DEMO_SUMMARY_MAX) }).ok, true);
});

test("buildDemoMessage: đúng mẫu của spec", () => {
  const text = buildDemoMessage({ code: "TASK-0012", title: "  Lọc   đơn  ", summary: "Lọc đơn theo ngày.", url: "https://os/x" });
  assert.equal(
    text,
    "🎬 Demo TASK-0012 · Lọc đơn — đã qua kiểm thử, chưa lên production.\nLọc đơn theo ngày.\nGóp ý: trả lời ngay ở đây hoặc trong việc: https://os/x",
  );
  assert.ok(text.startsWith(demoMessagePrefix("TASK-0012")));
});

test("buildDemoMessage: không có summary → bỏ dòng giữa", () => {
  const text = buildDemoMessage({ code: "TASK-0001", title: "T", summary: " ", url: "/u" });
  assert.equal(text, "🎬 Demo TASK-0001 · T — đã qua kiểm thử, chưa lên production.\nGóp ý: trả lời ngay ở đây hoặc trong việc: /u");
});

test("buildDemoMessage (OGS-331): chưa có mã TASK → không mã, không khoá KEY-n", () => {
  const text = buildDemoMessage({ code: null, title: "T", summary: "", url: "/u" });
  assert.equal(text, "🎬 Demo · T — đã qua kiểm thử, chưa lên production.\nGóp ý: trả lời ngay ở đây hoặc trong việc: /u");
});

test("previousDemoMatchers (OGS-331): nhận cả tin mới (TASK) lẫn tin cũ (KEY-n) — không gửi trùng", () => {
  const url = "https://os/spaces/s1/work-items/w1";
  const hit = (msg: string, ms: ReturnType<typeof previousDemoMatchers>) =>
    ms.some((m) => msg.startsWith(m.prefix) && (!m.contains || msg.includes(m.contains)));
  const ms = previousDemoMatchers("TASK-0012", "OGS-12", url);
  assert.ok(hit(buildDemoMessage({ code: "TASK-0012", title: "T", summary: "", url }), ms), "tin mới");
  assert.ok(hit("🎬 Demo OGS-12 · T — đã qua kiểm thử, chưa lên production.", ms), "tin cũ gửi trước OGS-331");
  assert.ok(!hit("🎬 Demo OGS-120 · T", ms) && !hit("🎬 Demo TASK-0120 · T", ms), "không nhận nhầm việc khác");
  const noCode = previousDemoMatchers(null, "OGS-12", url);
  assert.ok(hit(buildDemoMessage({ code: null, title: "T", summary: "", url }), noCode));
  assert.ok(!hit(buildDemoMessage({ code: null, title: "T", summary: "", url: "https://os/spaces/s1/work-items/w2" }), noCode), "việc khác chưa có mã");
  assert.deepEqual(previousDemoMatchers(null, null, ""), []);
});


test("isDemoRouteKind + demoChannelLabel", () => {
  assert.ok(isDemoRouteKind("product") && isDemoRouteKind("repo") && isDemoRouteKind("default"));
  assert.ok(!isDemoRouteKind("dm") && !isDemoRouteKind(1));
  assert.equal(demoChannelLabel({ name: "Dev team", type: "PUBLIC" }), "Dev team");
  assert.equal(demoChannelLabel({ name: "Kín", type: "PRIVATE" }), "Kín (riêng tư)");
  assert.equal(demoChannelLabel({ name: null, type: "PUBLIC" }), "(không tên)");
});

test("chữ bot gửi vào group: @ không thành nhắc tên", () => {
  const msg = buildDemoMessage({ code: "EXC-1", title: "Báo @all", summary: "gọi @everyone và @thang", url: "https://x" });
  assert.ok(!/@(all|everyone|thang)/.test(msg));
  assert.ok(msg.includes("@​all"));
});

test("parseDemoRequest: defer true / false / bỏ trống (null = bỏ trống); sai kiểu → lỗi", () => {
  assert.deepEqual(parseDemoRequest({ attachmentId: "a", summary: "x", defer: true }), {
    ok: true,
    value: { attachmentId: "a", summary: "x", defer: true },
  });
  const off = parseDemoRequest({ attachmentId: "a", defer: false });
  assert.ok(off.ok && off.value.defer === false);
  const missing = parseDemoRequest({ attachmentId: "a" });
  assert.ok(missing.ok && missing.value.defer === false);
  const nulled = parseDemoRequest({ attachmentId: "a", defer: null });
  assert.ok(nulled.ok && nulled.value.defer === false);
  for (const bad of ["true", 1, 0, {}]) {
    const parsed = parseDemoRequest({ attachmentId: "a", defer: bad });
    assert.equal(parsed.ok, false, `defer=${JSON.stringify(bad)}`);
  }
  // Lỗi attachmentId vẫn báo trước, kể cả khi defer.
  assert.equal(parseDemoRequest({ defer: true }).ok, false);
});

test("demoVideoMaxAgeMs: gửi ngay 6 giờ, lưu chờ gửi 3 ngày", () => {
  assert.equal(DEMO_VIDEO_MAX_AGE_HOURS, 6);
  assert.equal(DEMO_PENDING_MAX_AGE_DAYS, 3);
  assert.equal(demoVideoMaxAgeMs(false), 6 * 60 * 60 * 1000);
  assert.equal(demoVideoMaxAgeMs(true), 3 * 24 * 60 * 60 * 1000);
});

test("isDemoPendingExpired: dưới 3 ngày còn hạn, từ đủ 3 ngày là quá hạn", () => {
  const savedAt = new Date("2026-11-20T10:00:00Z");
  assert.equal(isDemoPendingExpired(savedAt, new Date("2026-11-20T10:00:00Z")), false);
  assert.equal(isDemoPendingExpired(savedAt, new Date("2026-11-23T09:59:59Z")), false);
  assert.equal(isDemoPendingExpired(savedAt, new Date("2026-11-23T10:00:00Z")), true);
  assert.equal(isDemoPendingExpired(savedAt, new Date("2026-11-30T00:00:00Z")), true);
  // Đồng hồ lệch (lưu "trong tương lai") → coi là còn hạn, không xoá nhầm.
  assert.equal(isDemoPendingExpired(savedAt, new Date("2026-11-19T00:00:00Z")), false);
});

test("demoReplacedLine: giờ Việt Nam; demoReplacedComment nêu group", () => {
  assert.equal(demoReplacedLine(new Date("2026-11-25T06:41:00Z")), "🔄 Video đã thay bằng bản mới lúc 13:41 25/11.");
  assert.equal(demoReplacedLine(new Date("2026-12-31T17:05:00Z")), "🔄 Video đã thay bằng bản mới lúc 00:05 01/01.");
  assert.match(demoReplacedComment("Tổ chức giải"), /thay video demo mới.*"Tổ chức giải"/);
});
