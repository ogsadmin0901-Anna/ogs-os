import { test } from "node:test";
import assert from "node:assert/strict";
import { DISCUSSION_LIMITS } from "./types";
import {
  absoluteUrl,
  buildMemoryDoc,
  chooseTargetSpace,
  decideReply,
  discoveryDescription,
  discoveryItemPath,
  discoveryKindFor,
  discussionPath,
  feedbackLabel,
  idsForPositions,
  memoryFileName,
  pendingSessionsReply,
  readOutList,
  noComment,
  replaceUsSection,
  savedReply,
  sourceLine,
  usListSection,
  US_SECTION_END,
  US_SECTION_START,
  validateDiscussionContent,
  validateStoryPatch,
  vnDayMonth,
  type MemoryStoryRow,
  type SpaceCandidate,
} from "./model";

const story = (over: Record<string, unknown> = {}) => ({
  title: "Xem lịch sử ván",
  story: "Là chủ club, tôi muốn xem lịch sử ván để đối soát",
  acceptance: ["Có danh sách ván 7 ngày", "Lọc theo bàn"],
  priority: "HIGH",
  ...over,
});

test("validateDiscussionContent trims and normalises a valid session", () => {
  const v = validateDiscussionContent({ title: "  Bảng điểm   mới ", summary: " Bàn về bảng điểm \r\n dòng 2 ", stories: [story({ priority: "low" }), story({ priority: undefined })] });
  assert.equal(v.title, "Bảng điểm mới");
  assert.equal(v.summary, "Bàn về bảng điểm \n dòng 2");
  assert.equal(v.stories[0].priority, "LOW");
  assert.equal(v.stories[1].priority, "MEDIUM");
  assert.deepEqual(v.stories[0].acceptance, ["Có danh sách ván 7 ngày", "Lọc theo bàn"]);
});

test("validateDiscussionContent enforces story count and lengths", () => {
  const base = { title: "T", summary: "S" };
  assert.throws(() => validateDiscussionContent({ ...base, stories: [] }), /ít nhất 1 US/);
  assert.throws(() => validateDiscussionContent({ ...base, stories: Array.from({ length: DISCUSSION_LIMITS.storiesMax + 1 }, () => story()) }), /Tối đa 15 US/);
  assert.doesNotThrow(() => validateDiscussionContent({ ...base, stories: Array.from({ length: DISCUSSION_LIMITS.storiesMax }, () => story()) }));
  assert.throws(() => validateDiscussionContent({ ...base, title: "x".repeat(201), stories: [story()] }), /Tên phiên dài quá 200/);
  assert.throws(() => validateDiscussionContent({ ...base, summary: "x".repeat(6_001), stories: [story()] }), /Tóm tắt dài quá/);
  assert.throws(() => validateDiscussionContent({ ...base, summary: "  ", stories: [story()] }), /Tóm tắt còn trống/);
  assert.throws(() => validateDiscussionContent({ ...base, stories: [story(), story({ title: "" })] }), /US số 2: tiêu đề còn trống/);
  assert.throws(() => validateDiscussionContent({ ...base, stories: [story({ story: "x".repeat(1_001) })] }), /US số 1: nội dung dài quá/);
  assert.throws(() => validateDiscussionContent({ ...base, stories: [story({ acceptance: [] })] }), /ít nhất 1 dòng/);
  assert.throws(() => validateDiscussionContent({ ...base, stories: [story({ acceptance: Array(7).fill("a") })] }), /tối đa 6 dòng/);
  assert.throws(() => validateDiscussionContent({ ...base, stories: [story({ acceptance: ["x".repeat(301)] })] }), /dòng 1 dài quá 300/);
  assert.throws(() => validateDiscussionContent({ ...base, stories: [story({ acceptance: "a" })] }), /danh sách dòng/);
  assert.throws(() => validateDiscussionContent({ ...base, stories: [story({ priority: "URGENT" })] }), /HIGH, MEDIUM, LOW/);
  assert.throws(() => validateDiscussionContent({ ...base, stories: ["x"] }), /US số 1 không hợp lệ/);
});

test("acceptance drops blank lines before counting; length counts characters not bytes", () => {
  const v = validateDiscussionContent({ title: "T", summary: "S", stories: [story({ acceptance: [" a ", "", "  "] })] });
  assert.deepEqual(v.stories[0].acceptance, ["a"]);
  assert.doesNotThrow(() => validateDiscussionContent({ title: "đ".repeat(200), summary: "S", stories: [story()] }));
});

test("validateStoryPatch keeps only sent fields and rejects empty patch", () => {
  assert.deepEqual(validateStoryPatch({ title: " Mới " }), { title: "Mới" });
  assert.deepEqual(validateStoryPatch({ priority: "high", acceptance: ["a"] }), { priority: "HIGH", acceptance: ["a"] });
  assert.throws(() => validateStoryPatch({}), /Không có gì để sửa/);
  assert.throws(() => validateStoryPatch({ story: "" }), /còn trống/);
});

test("discoveryKindFor: feedback board first, then Scrum, else none", () => {
  assert.equal(discoveryKindFor({ type: "SCRUM", feedbackBoard: true }), "feedback");
  assert.equal(discoveryKindFor({ type: "SCRUM", feedbackBoard: false }), "work_item");
  assert.equal(discoveryKindFor({ type: "KANBAN", feedbackBoard: false }), null);
});

test("chooseTargetSpace: requested key, prefer spaces with the product's project, ask when many, none when zero", () => {
  const exc: SpaceCandidate = { id: "s1", key: "EXC", name: "Execution", hasProductProject: true };
  const dev: SpaceCandidate = { id: "s2", key: "QMSDEV", name: "Phát triển", hasProductProject: false };
  const sb: SpaceCandidate = { id: "s3", key: "SB", name: "Scoreboard", hasProductProject: true };
  assert.deepEqual(chooseTargetSpace([exc, dev], "Scoreboard"), { kind: "ok", space: exc });
  assert.deepEqual(chooseTargetSpace([dev], "Scoreboard"), { kind: "ok", space: dev });
  const ask = chooseTargetSpace([exc, dev, sb], "Scoreboard");
  assert.equal(ask.kind, "ask");
  assert.ok(ask.kind === "ask" && ask.options.length === 2 && /EXC \(Execution\); SB \(Scoreboard\)/.test(ask.message) && /space = mã space/.test(ask.message));
  const twoPlain = chooseTargetSpace([dev, { ...dev, id: "s4", key: "OPS" }], "X");
  assert.equal(twoPlain.kind, "ask");
  assert.equal(chooseTargetSpace([], "Scoreboard").kind, "none");
  assert.deepEqual(chooseTargetSpace([exc, dev], "Scoreboard", "qmsdev"), { kind: "ok", space: dev });
  const bad = chooseTargetSpace([exc], "Scoreboard", "ZZZ");
  assert.ok(bad.kind === "none" && /"ZZZ"/.test(bad.message));
});

test("discussionPath opens the review box on the right page", () => {
  assert.equal(discussionPath({ id: "d1", spaceId: "s1", projectId: "p1", feedbackBoard: true }), "/spaces/s1/projects/p1?tab=discovery&discussion=d1");
  assert.equal(discussionPath({ id: "d1", spaceId: "s1", projectId: null, feedbackBoard: true }), "/spaces/s1/feedback?discussion=d1");
  assert.equal(discussionPath({ id: "d1", spaceId: "s1", projectId: null, feedbackBoard: false }), "/spaces/s1/discovery?discussion=d1");
  assert.equal(absoluteUrl("https://os.example.com/", "/a"), "https://os.example.com/a");
  assert.equal(absoluteUrl(undefined, "/a"), "/a");
  assert.equal(discoveryItemPath("feedback", "s1", "i1"), "/spaces/s1/feedback?selected=i1");
  assert.equal(discoveryItemPath("work_item", "s1", "w1"), "/spaces/s1/work-items/w1");
});

test("vnDayMonth uses VN time; sourceLine and description layout", () => {
  // 2026-11-22 18:00 UTC = 23/11 01:00 giờ VN
  const at = new Date("2026-11-22T18:00:00Z");
  assert.equal(vnDayMonth(at), "23/11");
  const src = sourceLine({ createdAt: at, speaker: "Thắng", link: "https://os/x" });
  assert.equal(src, "Từ trao đổi với Claude ngày 23/11 — Thắng — https://os/x");
  assert.equal(
    discoveryDescription({ story: "Là A muốn B để C", acceptance: ["a1", "a2"] }, src),
    "Là A muốn B để C\n\nTiêu chí chấp nhận:\n- a1\n- a2\n\nTừ trao đổi với Claude ngày 23/11 — Thắng — https://os/x",
  );
});

test("feedbackLabel shortens long titles", () => {
  assert.equal(feedbackLabel("Ngắn"), 'Feedback "Ngắn"');
  assert.equal(feedbackLabel("x".repeat(50)), `Feedback "${"x".repeat(40)}…"`);
});

test("readOutList / savedReply read numbers + titles only, in order", () => {
  const list = [
    { position: 2, title: "B" },
    { position: 1, title: "A" },
  ];
  assert.equal(readOutList(list), "1. A\n2. B");
  const said = savedReply({ target: "dự án Ra mắt", stories: list });
  assert.match(said, /^Đã lưu 2 US vào phiên trao đổi \(dự án Ra mắt\), chờ duyệt:\n1\. A\n2\. B\n/);
});

test("decideReply reports added, dropped, skipped and what is left", () => {
  const msg = decideReply("dự án X", {
    added: [
      { position: 3, label: "EXC-13" },
      { position: 1, label: "EXC-12" },
    ],
    dropped: [{ position: 2 }],
    skipped: [{ position: 9, reason: "không có trong phiên" }],
    pending: [{ position: 4, title: "D" }],
  });
  assert.equal(msg, "Đã đưa 2 US vào Discovery của dự án X: EXC-12, EXC-13.\nĐã bỏ US số 2.\nSố 9: không có trong phiên.\nCòn 1 US chờ:\n4. D");
  assert.equal(decideReply("sản phẩm Y", { added: [], dropped: [], skipped: [], pending: [] }), "Chưa đưa hay bỏ US nào.\nKhông còn US nào chờ duyệt.");
});

test("idsForPositions maps spoken numbers and reports unknown ones", () => {
  const stories = [
    { id: "a", position: 1 },
    { id: "b", position: 2 },
  ];
  assert.deepEqual(idsForPositions(stories, [2, 2, 5, 1]), { ids: ["b", "a"], unknown: [5] });
});

const rows: MemoryStoryRow[] = [
  { position: 2, title: "B", story: "Là b", acceptance: ["b1"], priority: "LOW", status: "DROPPED" },
  { position: 1, title: "A", story: "Là a\nmuốn", acceptance: ["a1", "a2"], priority: "HIGH", status: "ADDED", label: "EXC-12" },
  { position: 3, title: "C", story: "Là c", acceptance: ["c1"], priority: "MEDIUM", status: "PENDING" },
];

test("usListSection lists every US with status between markers", () => {
  const s = usListSection(rows);
  assert.ok(s.startsWith(US_SECTION_START) && s.endsWith(US_SECTION_END));
  assert.match(s, /1\. \*\*A\*\* — ưu tiên cao — đã vào Discovery \(EXC-12\)\n {3}Là a muốn\n {3}- a1\n {3}- a2/);
  assert.match(s, /2\. \*\*B\*\* — ưu tiên thấp — đã bỏ/);
  assert.match(s, /3\. \*\*C\*\* — ưu tiên vừa — chờ duyệt/);
});

test("replaceUsSection only touches the marked part; appends when markers were removed", () => {
  const doc = `# T\n\nngười sửa ở đây\n\n${US_SECTION_START}\ncũ\n${US_SECTION_END}\n\n## Ghi chú thêm\n`;
  assert.equal(replaceUsSection(doc, `${US_SECTION_START}\nmới\n${US_SECTION_END}`), `# T\n\nngười sửa ở đây\n\n${US_SECTION_START}\nmới\n${US_SECTION_END}\n\n## Ghi chú thêm\n`);
  assert.equal(replaceUsSection("# T\n\n", "X"), "# T\n\n## Danh sách US\n\nX\n");
  assert.equal(replaceUsSection(`a ${US_SECTION_START} không có mốc cuối`, "X"), `a ${US_SECTION_START} không có mốc cuối\n\n## Danh sách US\n\nX\n`);
});

test("buildMemoryDoc + memoryFileName", () => {
  const at = new Date("2026-11-23T03:00:00Z");
  const doc = buildMemoryDoc({ title: "Bảng điểm", summary: "## Bối cảnh\nabc", createdAt: at, speaker: "Thắng", project: "Ra mắt", product: "Scoreboard", link: "https://os/x", stories: rows });
  assert.match(doc, /^# Bảng điểm\n\n- Ngày: 23\/11\/2026\n- Người nói: Thắng \(trao đổi với Claude\)\n- Dự án: Ra mắt · Sản phẩm: Scoreboard\n- Phiên trên OS: https:\/\/os\/x\n/);
  assert.ok(doc.includes("## Tóm tắt\n\n## Bối cảnh\nabc"));
  assert.ok(doc.includes(US_SECTION_START) && doc.includes(US_SECTION_END));
  assert.equal(replaceUsSection(doc, usListSection(rows)), doc);
  assert.equal(memoryFileName(at, "Bảng/điểm"), "2026-11-23 Bảng-điểm.md");
  assert.equal(memoryFileName(at, "A", 2), "2026-11-23 A (2).md");
});

test("pendingSessionsReply reads each session with its pending numbers", () => {
  const at = new Date("2026-11-23T03:00:00Z");
  assert.equal(pendingSessionsReply([]), "Không có phiên trao đổi nào còn US chờ duyệt.");
  assert.equal(
    pendingSessionsReply([
      { title: "Bảng điểm", createdAt: at, createdBy: "Thắng", pending: [{ position: 2, title: "B" }] },
      { title: "Giải đấu", createdAt: at, createdBy: "Bình", pending: [] },
    ]),
    'Có 2 phiên:\nPhiên 1: "Bảng điểm" — 23/11, Thắng, còn 1 US chờ:\n2. B\nPhiên 2: "Giải đấu" — 23/11, Bình, đã duyệt hết.',
  );
});

test("file tóm tắt: chữ chứa dấu mốc không phá / nhân đoạn danh sách US", () => {
  assert.equal(noComment("a <!-- danh-sach-us --> b <!--/x--> c"), "a  danh-sach-us  b /x c");
  assert.equal(noComment("<!<!---->-->"), "<!");
  const section = "<!-- danh-sach-us -->\nMỚI\n<!-- /danh-sach-us -->";
  const doc = "đầu\n<!-- danh-sach-us -->\ncũ <!-- /danh-sach-us --> lẻ\n<!-- /danh-sach-us -->\ncuối";
  const once = replaceUsSection(doc, section);
  assert.equal(once, `đầu\n${section}\ncuối`);
  assert.equal(replaceUsSection(once, section), once);
});
