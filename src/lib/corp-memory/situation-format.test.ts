import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dueYmdOf,
  fitSituation,
  formatProductSituation,
  formatProjectSituation,
  groupItems,
  isSituationFresh,
  openSpaceIds,
  projectStatusLabel,
  situationSummary,
  SITUATION_MAX_AGE_MS,
  SITUATION_MAX_CHARS,
  type ProjectSituationInput,
  type SituationItem,
} from "./situation-format";

// 2026-11-22 07:30 UTC = 14:30 giờ VN
const NOW = new Date("2026-11-22T07:30:00Z");

const item = (n: number, over: Partial<SituationItem> = {}): SituationItem => ({
  code: `EXC-${n}`,
  title: `Việc số ${n}`,
  status: "TODO",
  typeName: "Task",
  dueYmd: null,
  atRisk: false,
  reopenCount: 0,
  labels: [],
  assigneeName: null,
  createdAt: new Date(`2026-11-${String(10 + (n % 10)).padStart(2, "0")}T02:00:00Z`),
  updatedAt: new Date(`2026-11-${String(10 + (n % 10)).padStart(2, "0")}T03:00:00Z`),
  projectId: "p1",
  ...over,
});

const projectInput = (over: Partial<ProjectSituationInput> = {}): ProjectSituationInput => ({
  now: NOW,
  projectName: "Ra mắt bảng điểm",
  projectStatus: "ON_TRACK",
  goalNote: "",
  endYmd: null,
  checkIn: null,
  openItems: [],
  doneCount: 0,
  feedback: [],
  learning: null,
  ...over,
});

test("groupItems: trễ hạn theo ngày VN, rủi ro, mở lại ≥ 2, chờ người, lỗi", () => {
  const items = [
    item(1, { dueYmd: "2026-11-21", assigneeName: "Bình" }),
    item(2, { dueYmd: "2026-11-22" }), // hôm nay (giờ VN) → chưa trễ
    item(3, { dueYmd: "2026-11-01", status: "IN_PROGRESS" }),
    item(4, { atRisk: true }),
    item(5, { reopenCount: 2 }),
    item(6, { reopenCount: 1 }),
    item(7, { labels: ["ai:can-nguoi"] }),
    item(8, { labels: ["ai:dang-code"] }),
    item(9, { typeName: "Bug" }),
    item(10, { status: "DONE", dueYmd: "2026-11-01", atRisk: true, typeName: "Bug" }),
  ];
  const g = groupItems(items, NOW);
  assert.equal(g.todo, 8);
  assert.equal(g.inProgress, 1);
  assert.deepEqual(g.overdue.map((i) => i.code), ["EXC-3", "EXC-1"]);
  assert.deepEqual(g.atRisk.map((i) => i.code), ["EXC-4"]);
  assert.deepEqual(g.reopened.map((i) => i.code), ["EXC-5"]);
  assert.deepEqual(g.waiting.map((i) => i.code), ["EXC-7"]);
  assert.deepEqual(g.bugs.map((i) => i.code), ["EXC-9"]);
});

test("formatProjectSituation: dòng đầu Cập nhật lúc giờ VN, có check-in, mã việc, bài học", () => {
  const text = formatProjectSituation(
    projectInput({
      goalNote: "300 người đăng ký",
      endYmd: "2026-12-31",
      checkIn: {
        createdAt: new Date("2026-11-20T03:00:00Z"),
        authorName: "Thắng",
        status: "AT_RISK",
        note: "Chậm ở khâu duyệt",
        targets: [{ name: "Người đăng ký", unit: "người", before: 120, after: 150, goal: 300 }],
      },
      openItems: [item(1, { dueYmd: "2026-11-21", assigneeName: "Bình" }), item(9, { typeName: "Bug", status: "IN_PROGRESS" })],
      doneCount: 4,
      feedback: [{ title: "Khách muốn xuất PDF", createdAt: new Date("2026-11-19T01:00:00Z") }],
      learning: { title: "Duyệt sớm", body: "Gửi spec trước 2 ngày", createdAt: new Date("2026-11-18T01:00:00Z") },
    }),
  );
  const lines = text.split("\n");
  assert.equal(lines[0], "Cập nhật lúc 22/11/2026 14:30 (giờ VN) — máy tự dựng từ dữ liệu OS, không sửa tay.");
  assert.ok(text.includes("# Tình hình hiện tại — Dự án Ra mắt bảng điểm"));
  assert.ok(text.includes("- Trạng thái: Có rủi ro · check-in 20/11/2026 (Thắng)"));
  assert.ok(text.includes("- Người đăng ký: 120 → 150 người (chỉ tiêu 300 người)"));
  assert.ok(text.includes("- 2 việc: Chưa làm 1 · Đang làm 1 · Đã xong 4"));
  assert.ok(text.includes("## Trễ hạn (1)\n- EXC-1 Việc số 1 — hạn 21/11 · Bình"));
  assert.ok(text.includes("## Lỗi đang mở (1)\n- EXC-9 Việc số 9 — Đang làm"));
  assert.ok(text.includes("## Góp ý khách mới (14 ngày, 1)\n- 19/11 · Khách muốn xuất PDF"));
  assert.ok(text.includes("## Bài học mới nhất\n- Duyệt sớm (18/11/2026): Gửi spec trước 2 ngày"));
  assert.ok(text.includes("- Hạn dự án: 31/12/2026"));
  assert.ok(!text.includes("## Có rủi ro"), "nhóm rỗng không in");
});

test("formatProjectSituation: mỗi danh sách ≤ 5 dòng, tổng ≤ 3.000 ký tự kể cả khi rất nhiều việc", () => {
  const many = Array.from({ length: 60 }, (_, i) =>
    item(i + 1, { title: `Một tiêu đề việc khá dài để thử cắt bớt số ${i + 1} `.repeat(3), dueYmd: "2026-11-01", atRisk: true, reopenCount: 3, labels: ["ai:cho-duyet-spec"], typeName: "Bug" }),
  );
  const text = formatProjectSituation(projectInput({ openItems: many, feedback: many.map((m) => ({ title: m.title, createdAt: NOW })) }));
  assert.ok(text.length <= SITUATION_MAX_CHARS, `dài ${text.length}`);
  assert.ok(text.includes("## Trễ hạn (60)"));
  const sections = text.split("\n## ").slice(1);
  for (const s of sections) assert.ok(s.split("\n").filter((l) => l.startsWith("- ")).length <= 5, s.slice(0, 40));
});

test("formatProjectSituation: không có việc → nói rõ không có việc mở", () => {
  const text = formatProjectSituation(projectInput({ projectStatus: "PENDING", doneCount: 0 }));
  assert.ok(text.includes("- Trạng thái: Chưa check-in"));
  assert.ok(text.includes("- Không có việc nào đang mở."));
});

test("formatProductSituation: từng dự án 1 dòng + ghi chú khi bỏ dữ liệu space riêng", () => {
  const text = formatProductSituation({
    now: NOW,
    productName: "Scoreboard",
    projects: [
      { id: "p1", name: "Ra mắt", status: "ON_TRACK" },
      { id: "p2", name: "Bảo trì", status: "PENDING" },
    ],
    openItems: [item(1, { dueYmd: "2026-11-01" }), item(2, { atRisk: true }), item(3, { projectId: "p2" }), item(4, { projectId: null })],
    doneCount: 0,
    feedback: [],
    omittedPrivate: true,
  });
  assert.ok(text.includes("# Tình hình hiện tại — Sản phẩm Scoreboard"));
  assert.ok(text.includes("## Dự án (2)\n- Ra mắt — 2 việc mở · 1 trễ · 1 rủi ro · Đúng tiến độ\n- Bảo trì — 1 việc mở · Chưa check-in"));
  assert.ok(text.includes("- 4 việc: Chưa làm 4 · Đang làm 0"));
  assert.ok(text.includes("không ghi ở đây"));
});

test("fitSituation: rút danh sách trước, cắt cứng sau cùng", () => {
  assert.equal(fitSituation((n) => "x".repeat(n * 10), 30), "x".repeat(30));
  const hard = fitSituation(() => "dòng\n".repeat(200), 100);
  assert.ok(hard.length <= 100);
  assert.ok(hard.endsWith("…(đã cắt bớt)"));
});

test("isSituationFresh: 6 giờ", () => {
  assert.equal(isSituationFresh(null, NOW), false);
  assert.equal(isSituationFresh(new Date(NOW.getTime() - SITUATION_MAX_AGE_MS + 1000), NOW), true);
  assert.equal(isSituationFresh(new Date(NOW.getTime() - SITUATION_MAX_AGE_MS), NOW), false);
});

test("dueYmdOf, projectStatusLabel, situationSummary, openSpaceIds", () => {
  assert.equal(dueYmdOf(new Date("2026-11-20T00:00:00Z"), new Date("2026-12-01T00:00:00Z")), "2026-11-20");
  assert.equal(dueYmdOf(null, new Date("2026-12-01T00:00:00Z")), "2026-12-01");
  assert.equal(dueYmdOf(null, null), null);
  assert.equal(projectStatusLabel("OFF_TRACK"), "Chệch tiến độ");
  assert.equal(situationSummary([item(1, { dueYmd: "2026-11-01" }), item(2, { typeName: "Bug" })], NOW), "Tình hình lúc 22/11/2026 14:30: 2 việc mở · 1 trễ hạn · 1 lỗi");
  assert.deepEqual([...openSpaceIds([{ spaceId: "a", members: 5 }, { spaceId: "b", members: 4 }], 5)], ["a"]);
  assert.deepEqual([...openSpaceIds([{ spaceId: "a", members: 0 }], 0)], []);
});
