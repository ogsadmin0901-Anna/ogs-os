import { test } from "node:test";
import assert from "node:assert/strict";
import { buildContext, contextItemChars, contextQuery, type ContextRow } from "./memory-context";
import { CONTEXT_LIMITS, MEMORY_LIMITS } from "./memory-model";

const NOW = new Date("2026-11-10T03:00:00Z");
const minutesAgo = (n: number) => new Date(NOW.getTime() - n * 60_000);

let seq = 0;
function row(over: Partial<ContextRow> = {}): ContextRow {
  seq += 1;
  return {
    id: `m${seq}`,
    title: `Mục ${seq}`,
    summary: null,
    kind: "CONVENTION",
    roles: [],
    content: "Nội dung ngắn",
    pinned: true,
    tags: [],
    status: "ACTIVE",
    expiresAt: null,
    updatedAt: minutesAgo(seq),
    fileCaptions: [],
    ...over,
  };
}

const ids = (items: ReadonlyArray<{ id: string }>) => items.map((i) => i.id);

// ---------- buildContext ----------

test("buildContext: pinned xếp theo cập nhật mới nhất trước, không đổi mảng vào", () => {
  const old = row({ id: "old", updatedAt: minutesAgo(300) });
  const mid = row({ id: "mid", updatedAt: minutesAgo(200) });
  const neu = row({ id: "new", updatedAt: minutesAgo(1) });
  const input = [old, neu, mid];
  const ctx = buildContext(input, [], { role: "dev", now: NOW });
  assert.deepEqual(ids(ctx.pinned), ["new", "mid", "old"]);
  assert.deepEqual(ids(input), ["old", "new", "mid"]);
  assert.equal(ctx.truncated, false);
});

test("buildContext: pinned vượt 20.000 ký tự → bỏ phần cũ hơn, truncated = true, không lỗi", () => {
  const big = (id: string, minutes: number) => row({ id, title: id, content: "a".repeat(4_500), updatedAt: minutesAgo(minutes) });
  const rows = [big("p5", 50), big("p1", 10), big("p3", 30), big("p2", 20), big("p4", 40)];
  const ctx = buildContext(rows, [], { role: "dev", now: NOW });
  assert.deepEqual(ids(ctx.pinned), ["p1", "p2", "p3", "p4"]);
  assert.equal(ctx.truncated, true);
  const total = ctx.pinned.reduce((sum, i) => sum + contextItemChars(i), 0);
  assert.ok(total <= CONTEXT_LIMITS.pinnedChars, `tổng ${total}`);
  // Nội dung pinned giữ nguyên, không cắt.
  assert.equal(ctx.pinned[0].content.length, 4_500);
});

test("buildContext: vừa đủ trần thì không báo truncated", () => {
  const one = row({ id: "only", title: "t", summary: null, content: "x".repeat(CONTEXT_LIMITS.pinnedChars - 1) });
  const ctx = buildContext([one], [], { role: "dev", now: NOW });
  assert.deepEqual(ids(ctx.pinned), ["only"]);
  assert.equal(ctx.truncated, false);
});

test("buildContext: mục ARCHIVED / DRAFT / hết hạn / không Luôn đưa không bao giờ lọt vào", () => {
  const ok = row({ id: "ok" });
  const archived = row({ id: "archived", status: "ARCHIVED" });
  const draft = row({ id: "draft", status: "DRAFT" });
  const expired = row({ id: "expired", expiresAt: minutesAgo(1) });
  const notPinned = row({ id: "not-pinned", pinned: false });
  const future = row({ id: "future", expiresAt: new Date(NOW.getTime() + 86_400_000) });
  const ctx = buildContext([ok, archived, draft, expired, notPinned, future], [archived, draft, expired, row({ id: "rel", pinned: false })], {
    role: "dev",
    now: NOW,
  });
  assert.deepEqual(ids(ctx.pinned), ["ok", "future"]);
  assert.deepEqual(ids(ctx.related), ["rel"]);
});

test("buildContext: lọc theo vai — roles rỗng = mọi vai, pm cũ = po", () => {
  const all = row({ id: "all", roles: [] });
  const dev = row({ id: "dev", roles: ["dev"] });
  const pm = row({ id: "pm", roles: ["pm", "research"] });
  const ctx = buildContext([all, dev, pm], [row({ id: "rel-dev", pinned: false, roles: ["dev"] })], { role: "PM", now: NOW });
  assert.deepEqual(ids(ctx.pinned), ["all", "pm"]);
  assert.deepEqual(ctx.pinned[1].roles, ["po", "research"]);
  assert.deepEqual(ctx.related, []);
});

test("buildContext: related ≤ 8 mục, nội dung cắt ≤ 1.500 ký tự (+ …), không lặp mục đã ở pinned", () => {
  const pinned = row({ id: "pin" });
  const long = row({ id: "long", pinned: false, content: "b".repeat(5_000) });
  const short = row({ id: "short", pinned: false, content: "ngắn" });
  const rest = Array.from({ length: 10 }, (_, i) => row({ id: `r${i}`, pinned: false }));
  const ctx = buildContext([pinned], [pinned, long, short, long, ...rest], { role: "dev", now: NOW });
  assert.equal(ctx.related.length, CONTEXT_LIMITS.relatedItems);
  assert.deepEqual(ids(ctx.related).slice(0, 4), ["long", "short", "r0", "r1"]);
  assert.ok(!ids(ctx.related).includes("pin"));
  const cut = ctx.related[0].content;
  assert.ok(cut.length <= CONTEXT_LIMITS.relatedItemChars, `dài ${cut.length}`);
  assert.ok(cut.endsWith("…"));
  assert.equal(ctx.related[1].content, "ngắn");
});

test("buildContext: mục Luôn đưa bị bỏ vì trần vẫn có thể xuất hiện ở related (bản cắt)", () => {
  const a = row({ id: "a", content: "a".repeat(15_000), updatedAt: minutesAgo(1) });
  const b = row({ id: "b", content: "b".repeat(15_000), updatedAt: minutesAgo(2) });
  const ctx = buildContext([a, b], [b], { role: "dev", now: NOW });
  assert.deepEqual(ids(ctx.pinned), ["a"]);
  assert.equal(ctx.truncated, true);
  assert.deepEqual(ids(ctx.related), ["b"]);
  assert.equal(ctx.related[0].pinned, true);
  assert.ok(ctx.related[0].content.length <= CONTEXT_LIMITS.relatedItemChars);
});

test("buildContext: giữ chú thích ảnh, bỏ trường nội bộ (status / updatedAt)", () => {
  const ctx = buildContext([row({ id: "cap", fileCaptions: ["Nút Lưu bị che"] })], [], { role: "dev", now: NOW });
  assert.deepEqual(ctx.pinned[0], {
    id: "cap",
    title: ctx.pinned[0].title,
    summary: null,
    kind: "CONVENTION",
    roles: [],
    content: "Nội dung ngắn",
    pinned: true,
    tags: [],
    fileCaptions: ["Nút Lưu bị che"],
  });
});

// ---------- contextQuery ----------

test("contextQuery: tiêu đề + nhãn + đầu mô tả, bỏ HTML / Markdown / link", () => {
  const q = contextQuery({
    title: "Màn hình đăng nhập",
    labels: ["frontend", "auth"],
    description: '<h2>Mục tiêu</h2><p>Cho phép <strong>đăng nhập</strong> bằng <a href="https://x.com/a">Google</a> ![ảnh](https://cdn.example.com/a.png)</p>',
  });
  assert.ok(q);
  assert.match(q, /^Màn hình đăng nhập frontend auth Mục tiêu Cho phép/);
  assert.match(q, /Google/);
  for (const noise of ["strong", "href", "https", "cdn", "png", "<", "*", "!", "("]) assert.ok(!q.includes(noise), `còn "${noise}" trong: ${q}`);
});

test("contextQuery: Markdown thuần cũng bỏ ký hiệu", () => {
  const q = contextQuery({ title: "Sửa lỗi", description: "## Bối cảnh\n- **Giờ** hiển thị `sai`\n> xem [tài liệu](https://docs.x/y)" });
  assert.equal(q, "Sửa lỗi Bối cảnh Giờ hiển thị sai xem tài liệu");
});

test("contextQuery: chỉ lấy ~300 ký tự đầu mô tả, không cắt giữa từ", () => {
  const description = `${Array.from({ length: 100 }, (_, i) => `chữ${i}`).join(" ")} CUOIMOTA`;
  const q = contextQuery({ title: "T", labels: [], description });
  assert.ok(q);
  assert.ok(!q.includes("CUOIMOTA"));
  assert.ok(q.length <= "T ".length + 300, `dài ${q.length}`);
  assert.match(q, /chữ\d+$/);
});

test("contextQuery: không có chữ nào → null", () => {
  assert.equal(contextQuery({ title: "  ", labels: [], description: null }), null);
  assert.equal(contextQuery({ title: "", labels: [""], description: "<p></p>**  **" }), null);
});

test("contextQuery: bỏ từ lặp, không vượt giới hạn câu tìm", () => {
  assert.equal(contextQuery({ title: "Đăng nhập", labels: ["đăng", "Nhập"], description: "đăng nhập lỗi" }), "Đăng nhập lỗi");
  const q = contextQuery({ title: Array.from({ length: 200 }, (_, i) => `tu${i}`).join(" ") });
  assert.ok(q && q.length <= MEMORY_LIMITS.query);
});

test("buildContext: trần Luôn đưa theo vai — marketing 40.000 ký tự (mỗi sản phẩm 1 mục), vai khác 20.000; tag đi kèm mục", () => {
  const products = Array.from({ length: 25 }, (_, i) => row({ id: `p${i}`, roles: ["marketing"], tags: ["san-pham"], content: "x".repeat(1_000) }));
  const mkt = buildContext(products, [], { role: "marketing", now: NOW });
  assert.equal(mkt.pinned.length, 25);
  assert.equal(mkt.truncated, false);
  assert.deepEqual(mkt.pinned[0]!.tags, ["san-pham"]);
  const big = Array.from({ length: 25 }, (_, i) => row({ id: `d${i}`, content: "x".repeat(1_000) }));
  const dev = buildContext(big, [], { role: "dev", now: NOW });
  assert.ok(dev.pinned.length < 25);
  assert.equal(dev.truncated, true);
});
