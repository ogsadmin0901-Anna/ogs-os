import { test } from "node:test";
import assert from "node:assert/strict";
import { buildContextPack, clip, CONTEXT_PACK_MAX, OVERVIEW_CHARS, type ContextPackInput } from "./context-pack";

const base = (over: Partial<ContextPackInput> = {}): ContextPackInput => ({
  subject: "Dự án Ra mắt",
  task: null,
  corpOverview: [],
  productOverview: [],
  situation: [],
  notes: [],
  ...over,
});

test("buildContextPack: việc → tình hình → tổng quan sản phẩm → công ty, có đường dẫn file", () => {
  const md = buildContextPack(
    base({
      subject: "Việc EXC-12",
      task: { code: "EXC-12", title: "Xuất PDF", status: "IN_PROGRESS", stage: "Chờ duyệt", description: "Khách cần file PDF" },
      situation: [{ path: "Công ty/Scoreboard/Ra mắt/Tình hình hiện tại.md", content: "Cập nhật lúc …" }],
      productOverview: [{ path: "Công ty/Scoreboard/Tổng quan sản phẩm.md", content: "Bảng điểm cho club" }],
      corpOverview: [{ path: "Công ty/Tổng quan Arena.md", content: "Arena làm phần mềm bida" }],
    }),
  );
  assert.ok(md.startsWith("# Bối cảnh — Việc EXC-12"));
  assert.ok(md.includes("## Việc EXC-12: Xuất PDF\n- Trạng thái: Đang làm · Chờ duyệt\n\nKhách cần file PDF"));
  const order = ["## Việc EXC-12", "## Tình hình hiện tại", "## Tổng quan sản phẩm", "## Tổng quan công ty"].map((h) => md.indexOf(h));
  assert.ok(order.every((i) => i >= 0));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.ok(md.includes("### Công ty/Tổng quan Arena.md"));
});

test("buildContextPack: tổng quan ≤ 5.000 ký tự, cả gói ≤ 20.000 ký tự", () => {
  const long = "dòng nội dung\n".repeat(500);
  const md = buildContextPack(
    base({
      corpOverview: [1, 2, 3].map((n) => ({ path: `Tổng quan ${n}.md`, content: "x".repeat(9_000) })),
      productOverview: [1, 2].map((n) => ({ path: `SP/Tổng quan ${n}.md`, content: "y".repeat(9_000) })),
    }),
  );
  assert.ok(md.length <= CONTEXT_PACK_MAX, `dài ${md.length}`);
  const one = buildContextPack(base({ corpOverview: [{ path: "Tổng quan.md", content: long.repeat(2) }] }));
  const body = one.split("### Tổng quan.md\n\n")[1].trimEnd();
  assert.ok(body.length <= OVERVIEW_CHARS, `tổng quan dài ${body.length}`);
  assert.ok(body.endsWith("(đã cắt bớt — đọc đủ bằng read_memory)"));
});

test("buildContextPack: ghi phần còn thiếu", () => {
  const md = buildContextPack(base({ notes: ['Sản phẩm chưa có file "Tổng quan…".'] }));
  assert.ok(md.includes('## Còn thiếu\n- Sản phẩm chưa có file "Tổng quan…".'));
});

test("clip: giữ nguyên khi vừa, cắt ở cuối dòng khi dài", () => {
  assert.equal(clip("  ngắn  ", 10), "ngắn");
  const cut = clip("aaaa\nbbbb\ncccc", 12, "…");
  assert.ok(cut.length <= 12);
  assert.equal(cut, "aaaa\nbbbb\n…");
});
