import { test } from "node:test";
import assert from "node:assert/strict";
import {
  countRoleKnowledge,
  effortLabel,
  formatUsd,
  knowledgeSourceLabel,
  limitLines,
  normalizeTaskCode,
  parseInline,
  parseLimits,
  parseMarkdown,
  previewErrorMessage,
  reportFreshness,
  reportTimeLabel,
  roleCards,
  roleInstances,
  ROLE_PROFILE_STALE_HOURS,
  toolChips,
  type ProfileRow,
} from "./role-view";

const NOW = new Date("2026-11-10T08:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

test("reportFreshness: chưa báo / mới / quá 2 lần chu kỳ báo là lâu chưa báo", () => {
  assert.equal(reportFreshness(null, NOW), "never");
  assert.equal(reportFreshness("không phải ngày", NOW), "never");
  assert.equal(reportFreshness(hoursAgo(1), NOW), "fresh");
  assert.equal(reportFreshness(hoursAgo(ROLE_PROFILE_STALE_HOURS), NOW), "fresh", "đúng ngưỡng vẫn còn mới");
  assert.equal(reportFreshness(hoursAgo(ROLE_PROFILE_STALE_HOURS + 0.01), NOW), "stale");
  assert.equal(reportFreshness(hoursAgo(30).toISOString(), NOW), "stale");
});

test("reportTimeLabel: giờ Việt Nam, không phụ thuộc múi giờ máy", () => {
  assert.equal(reportTimeLabel("2026-11-10T01:05:00Z"), "08:05 10/11/2026");
  assert.equal(reportTimeLabel("2026-11-09T18:30:00Z"), "01:30 10/11/2026", "qua nửa đêm giờ VN");
});

test("toolChips: gộp nhóm theo thứ tự cố định, trình duyệt từ cờ hoặc mcp__browser__*, lạ giữ tên gốc", () => {
  assert.deepEqual(
    toolChips(["Bash", "Read", "Grep", "Glob", "Edit", "Write"], false).map((c) => c.label),
    ["Đọc code", "Sửa code", "Chạy lệnh"],
  );
  assert.deepEqual(toolChips(["WebSearch", "WebFetch"], false), [{ label: "Tìm trên web", tools: ["WebSearch", "WebFetch"] }]);
  assert.deepEqual(toolChips(["Read"], true).map((c) => c.label), ["Đọc code", "Mở trình duyệt"]);
  const withMcp = toolChips(["Read", "mcp__browser__browser_click", "mcp__browser__browser_snapshot"], false);
  assert.deepEqual(withMcp.map((c) => c.label), ["Đọc code", "Mở trình duyệt"]);
  assert.deepEqual(withMcp[1].tools, ["mcp__browser__browser_click", "mcp__browser__browser_snapshot"]);
  assert.deepEqual(toolChips(["Bash(npm test:*)", "TodoWrite", "TodoWrite"], false), [
    { label: "Chạy lệnh", tools: ["Bash(npm test:*)"] },
    { label: "TodoWrite", tools: ["TodoWrite"] },
  ]);
  assert.deepEqual(toolChips([], false), []);
});

test("parseLimits + limitLines: đọc JSON, sai kiểu → null; trần ngày null = Không giới hạn ngày", () => {
  const limits = parseLimits({ maxTurns: 40, maxBudgetUsd: 2.5, runTimeoutMin: 30, dailyBudgetUsd: 20 });
  assert.deepEqual(limits, { maxTurns: 40, maxBudgetUsd: 2.5, runTimeoutMin: 30, dailyBudgetUsd: 20 });
  assert.deepEqual(limitLines(limits!), ["Tối đa 40 bước", "$2.5 mỗi lượt", "30 phút mỗi lượt", "$20 mỗi ngày"]);
  const noDaily = parseLimits({ maxTurns: 10, maxBudgetUsd: 1, runTimeoutMin: 15, dailyBudgetUsd: null });
  assert.equal(limitLines(noDaily!)[3], "Không giới hạn ngày");
  assert.equal(parseLimits({ maxTurns: 10, maxBudgetUsd: 1, runTimeoutMin: 15 })?.dailyBudgetUsd, null, "thiếu trần ngày = tắt");
  assert.equal(parseLimits(null), null);
  assert.equal(parseLimits([1, 2]), null);
  assert.equal(parseLimits({ maxTurns: "40", maxBudgetUsd: 1, runTimeoutMin: 15 }), null);
  assert.equal(parseLimits({ maxTurns: 40, maxBudgetUsd: 1, runTimeoutMin: 15, dailyBudgetUsd: -1 }), null);
});

test("formatUsd / effortLabel / knowledgeSourceLabel", () => {
  assert.equal(formatUsd(2), "$2");
  assert.equal(formatUsd(0.5), "$0.5");
  assert.equal(formatUsd(1.25), "$1.25");
  assert.equal(formatUsd(1.999), "$2");
  assert.equal(effortLabel(null), "Mặc định");
  assert.equal(effortLabel("high"), "Cao");
  assert.equal(effortLabel("xhigh"), "Rất cao");
  assert.equal(effortLabel("turbo"), "turbo");
  assert.equal(knowledgeSourceLabel("os"), "Lấy từ OS");
  assert.equal(knowledgeSourceLabel("file"), "Lấy từ file");
  assert.equal(knowledgeSourceLabel("khác"), "khác");
});

test("countRoleKnowledge: mục của vai + mục mọi vai (roles rỗng); pm cũ = po; Luôn đưa chỉ tính mục đang dùng", () => {
  const rows = [
    { roles: [], status: "ACTIVE" as const, pinned: true },
    { roles: ["dev"], status: "ACTIVE" as const, pinned: false },
    { roles: ["dev", "tester"], status: "DRAFT" as const, pinned: true },
    { roles: ["pm"], status: "ACTIVE" as const, pinned: true },
    { roles: ["review"], status: "ACTIVE" as const, pinned: true },
    { roles: ["dev"], status: "ARCHIVED" as const, pinned: true },
  ];
  assert.deepEqual(countRoleKnowledge(rows, "dev"), { active: 2, pinned: 1, draft: 1 });
  assert.deepEqual(countRoleKnowledge(rows, "po"), { active: 2, pinned: 2, draft: 0 });
  assert.deepEqual(countRoleKnowledge(rows, "research"), { active: 1, pinned: 1, draft: 0 });
});

const profile = (over: Partial<ProfileRow>): ProfileRow => ({
  id: over.agentName ?? "x",
  agentName: "dev-1",
  botName: "Agent Dev",
  role: "dev",
  model: "claude-opus-4-5",
  effort: "high",
  runnerVersion: "1.0.0",
  reportedAt: hoursAgo(1),
  ...over,
});

test("roleInstances: chỉ vai đó, mới báo trước, đánh dấu khung vai trò khác bản mới nhất", () => {
  const rows = [
    profile({ agentName: "dev-1", reportedAt: hoursAgo(3), promptMd: "# cũ", runnerVersion: "0.9.0" }),
    profile({ agentName: "dev-2", reportedAt: hoursAgo(1), promptMd: "# mới", limits: { maxTurns: 150, maxBudgetUsd: 3 } }),
    profile({ agentName: "dev-3", reportedAt: hoursAgo(20), promptMd: "# mới" }),
    profile({ agentName: "po", role: "pm", reportedAt: hoursAgo(1), promptMd: "# po" }),
  ];
  const dev = roleInstances(rows, "dev", NOW);
  assert.deepEqual(dev.map((i) => i.agentName), ["dev-2", "dev-1", "dev-3"]);
  assert.deepEqual(dev.map((i) => i.samePromptAsLatest), [true, false, true]);
  assert.deepEqual(dev.map((i) => i.freshness), ["fresh", "fresh", "stale"]);
  assert.equal(dev[1].runnerVersion, "0.9.0");
  assert.deepEqual(dev.map((i) => i.maxTurns), [150, null, null], "trần lượt theo limits.maxTurns của từng bản");
  assert.deepEqual(roleInstances(rows, "po", NOW).map((i) => i.agentName), ["po"], "role 'pm' cũ = po");
  assert.equal(roleInstances([profile({})], "dev", NOW)[0].samePromptAsLatest, null, "không có promptMd → không so");
});

test("roleCards: đủ các vai theo thứ tự; vai chưa báo → latest null, 0 bản; đếm bản theo agentName khác nhau", () => {
  const rows = [
    profile({ id: "a", agentName: "dev-1", reportedAt: hoursAgo(2) }),
    profile({ id: "b", agentName: "dev-1", reportedAt: hoursAgo(1), botName: "Bot khác" }),
    profile({ id: "c", agentName: "dev-2", reportedAt: hoursAgo(5), model: "claude-sonnet" }),
  ];
  const cards = roleCards(rows, [{ roles: [], status: "ACTIVE", pinned: true }], NOW);
  assert.deepEqual(cards.map((c) => c.role), ["po", "dev", "review", "uiux", "tester", "research", "marketing", "cskh", "ketoan", "meeting"]);
  const dev = cards[1];
  assert.equal(dev.instanceCount, 2);
  assert.equal(dev.latest?.id, "b");
  assert.equal(dev.latest?.model, "claude-opus-4-5");
  assert.deepEqual(dev.counts, { active: 1, pinned: 1, draft: 0 });
  assert.equal(cards[0].latest, null);
  assert.equal(cards[0].instanceCount, 0);
  assert.deepEqual(cards[0].counts, { active: 1, pinned: 1, draft: 0 }, "mục mọi vai tính cho cả vai chưa chạy");
});

test("normalizeTaskCode + previewErrorMessage", () => {
  assert.equal(normalizeTaskCode(" exc-12 "), "EXC-12");
  assert.equal(normalizeTaskCode("EXC 905"), null);
  assert.equal(normalizeTaskCode("EXC-"), null);
  assert.equal(normalizeTaskCode(""), null);
  assert.equal(
    previewErrorMessage("Task không tồn tại hoặc bạn không có quyền xem", { task: "EXC-12", project: null }),
    "Không thấy việc EXC-12 — kiểm tra lại mã, hoặc bạn không có quyền xem việc này",
  );
  assert.equal(previewErrorMessage("Dự án không tồn tại", { task: null, project: "abc" }), "Không thấy dự án này — tải lại trang rồi chọn lại");
  assert.equal(previewErrorMessage("EXC-12 không thuộc space QMS", { task: "EXC-12", project: null }), "EXC-12 không thuộc space QMS");
});

test("parseInline: code, đậm (chứa code), nghiêng; HTML giữ nguyên là chữ", () => {
  assert.deepEqual(parseInline("**Đọc `AGENTS.md` trước** rồi code"), [
    { type: "strong", children: [{ type: "text", text: "Đọc " }, { type: "code", text: "AGENTS.md" }, { type: "text", text: " trước" }] },
    { type: "text", text: " rồi code" },
  ]);
  assert.deepEqual(parseInline("nhánh `ai/<MÃ-US>` và *chú ý*"), [
    { type: "text", text: "nhánh " },
    { type: "code", text: "ai/<MÃ-US>" },
    { type: "text", text: " và " },
    { type: "em", children: [{ type: "text", text: "chú ý" }] },
  ]);
  assert.deepEqual(parseInline("<script>alert(1)</script>"), [{ type: "text", text: "<script>alert(1)</script>" }]);
  assert.deepEqual(parseInline("2 * 3 * 4"), [{ type: "text", text: "2 * 3 * 4" }], "dấu * rời không phải nghiêng");
  assert.deepEqual(parseInline("`a*b*c`"), [{ type: "code", text: "a*b*c" }]);
  assert.deepEqual(parseInline(""), []);
});

test("parseMarkdown: tiêu đề, đoạn nối dòng, danh sách số lồng gạch đầu dòng + code trong mục, trích dẫn, bảng, đường kẻ", () => {
  const md = [
    "# Bạn là Agent Dev",
    "",
    "Dòng một",
    "dòng hai **đậm**.",
    "",
    "## Luật",
    "",
    "1. **Đọc** trước khi code",
    "   (nối tiếp mục 1).",
    "2. Phân loại:",
    "   - **Chặn** → hỏi",
    "   - Không chặn",
    "3. Báo cáo:",
    "   ```",
    "   Đã làm: …",
    "     thụt",
    "   ```",
    "",
    "> Người viết: PO",
    "",
    "| Cột A | Cột B |",
    "|---|---|",
    "| 1 | `x` |",
    "---",
    "- a",
    "",
    "- b",
  ].join("\n");
  const blocks = parseMarkdown(md);
  assert.deepEqual(
    blocks.map((b) => b.type),
    ["heading", "paragraph", "heading", "list", "quote", "table", "rule", "list"],
  );
  assert.deepEqual(blocks[0], { type: "heading", level: 1, content: [{ type: "text", text: "Bạn là Agent Dev" }] });
  assert.deepEqual(blocks[1], {
    type: "paragraph",
    content: [{ type: "text", text: "Dòng một dòng hai " }, { type: "strong", children: [{ type: "text", text: "đậm" }] }, { type: "text", text: "." }],
  });
  const list = blocks[3];
  assert.ok(list.type === "list");
  assert.equal(list.ordered, true);
  assert.equal(list.start, 1);
  assert.equal(list.items.length, 3);
  assert.deepEqual(list.items[0].content.at(-1), { type: "text", text: " trước khi code (nối tiếp mục 1)." });
  const nested = list.items[1].blocks[0];
  assert.ok(nested.type === "list");
  assert.equal(nested.ordered, false);
  assert.equal(nested.items.length, 2);
  assert.deepEqual(list.items[2].blocks, [{ type: "code", text: "Đã làm: …\n  thụt" }]);
  assert.deepEqual(blocks[4], { type: "quote", content: [{ type: "text", text: "Người viết: PO" }] });
  const table = blocks[5];
  assert.ok(table.type === "table");
  assert.equal(table.rows.length, 2, "bỏ dòng kẻ |---|");
  assert.deepEqual(table.rows[1][1], [{ type: "code", text: "x" }]);
  const loose = blocks[7];
  assert.ok(loose.type === "list");
  assert.equal(loose.items.length, 2, "danh sách có dòng trống giữa các mục vẫn là 1 danh sách");
});

test("parseMarkdown: khối code không đóng chạy tới hết; danh sách đổi kiểu thành danh sách mới; CRLF", () => {
  assert.deepEqual(parseMarkdown("```\nchưa đóng\n<b>x</b>"), [{ type: "code", text: "chưa đóng\n<b>x</b>" }]);
  const blocks = parseMarkdown("- a\r\n1. b\r\n");
  assert.deepEqual(blocks.map((b) => (b.type === "list" ? b.ordered : b.type)), [false, true]);
  assert.deepEqual(parseMarkdown("   \n\n"), []);
});
