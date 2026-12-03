// node:test — chạy: node --import tsx --test src/lib/corp-memory/notes.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyAgentNote,
  archiveDigestLine,
  archiveDigestLines,
  ARCHIVE_DIGEST_IDEA_MAX,
  ARCHIVE_DIGEST_MAX_CHARS,
  buildDigestSection,
  buildNoteSection,
  isDigestSection,
  mergeDigestLines,
  mergeIntoArchive,
  NOTE_ARCHIVE_THRESHOLD,
  NOTE_FILE,
  noteSectionDates,
  noteFileKey,
  notesSummary,
  parseNoteInput,
  splitSections,
  withArchiveDigest,
} from "@/lib/corp-memory/notes";

const DATE = new Date("2026-11-18T03:00:00Z");
const section = (code: string, kind: Parameters<typeof buildNoteSection>[0]["kind"], title: string, content = "nội dung") =>
  buildNoteSection({ code, taskTitle: `Việc ${code}`, kind, title, contentMd: content, role: "dev", date: DATE });

test("parseNoteInput: kiểm task / kind / title ≤ 120 / contentMd ≤ 3000", () => {
  const ok = parseNoteInput({ task: " exc-12 ", kind: "spec", title: " Chốt API ", contentMd: "abc" });
  assert.deepEqual(ok, { ok: true, value: { task: "EXC-12", kind: "spec", title: "Chốt API", contentMd: "abc" } });
  assert.equal(parseNoteInput({ task: "EXC-12", kind: "lol", title: "a", contentMd: "b" }).ok, false);
  assert.equal(parseNoteInput({ task: "", kind: "spec", title: "a", contentMd: "b" }).ok, false);
  assert.equal(parseNoteInput({ task: "EXC-12", kind: "spec", title: "x".repeat(121), contentMd: "b" }).ok, false);
  assert.equal(parseNoteInput({ task: "EXC-12", kind: "spec", title: "a", contentMd: "x".repeat(3001) }).ok, false);
  assert.equal(parseNoteInput({ task: "EXC-12", kind: "spec", title: "a", contentMd: "  " }).ok, false);
  assert.equal(parseNoteInput(null).ok, false);
});

test("NOTE_FILE: spec + decision → Spec & quyết định; code + review → Code & kiến trúc; test → Kiểm thử; research → Nghiên cứu", () => {
  assert.equal(NOTE_FILE.spec.name, "Spec & quyết định.md");
  assert.equal(NOTE_FILE.decision.name, "Spec & quyết định.md");
  assert.equal(NOTE_FILE.code.name, "Code & kiến trúc.md");
  assert.equal(NOTE_FILE.review.name, "Code & kiến trúc.md");
  assert.equal(NOTE_FILE.test.name, "Kiểm thử.md");
  assert.equal(NOTE_FILE.research.name, "Nghiên cứu.md");
  assert.equal(NOTE_FILE.summary.name, "Tổng kết việc.md");
  assert.equal(noteFileKey("f1", "decision"), noteFileKey("f1", "spec"), "cùng file → cùng khoá");
  assert.notEqual(noteFileKey("f1", "spec", true), noteFileKey("f1", "spec"), "file lưu trữ khoá riêng");
});

test("buildNoteSection: tiêu đề ## <mã> <tên việc> — <title>, dòng loại · vai · ngày; tiêu đề trong nội dung bị hạ cấp", () => {
  const s = buildNoteSection({ code: "EXC-12", taskTitle: "Làm API", kind: "spec", title: "Chốt", contentMd: "## Phần A\nchi tiết", role: "po", date: DATE });
  assert.match(s, /^## EXC-12 Làm API — Chốt\n_Spec · po · 18\/11\/2026_\n\n### Phần A\nchi tiết$/);
});

test("splitSections: tách theo ## ngoài khối code, giữ phần đầu file", () => {
  const md = "# Spec\n\nlời mở\n\n## A\nx\n```\n## không phải mục\n```\n\n## B\ny\n";
  const { preamble, sections } = splitSections(md);
  assert.equal(preamble, "# Spec\n\nlời mở");
  assert.equal(sections.length, 2);
  assert.match(sections[0], /không phải mục/);
});

test("applyAgentNote: file trống → tạo đầu file + mục mới", () => {
  const r = applyAgentNote("", section("EXC-1", "spec", "A"), { code: "EXC-1", kind: "spec", fileName: "Spec & quyết định.md" });
  assert.match(r.content, /^# Spec & quyết định\n/);
  assert.equal(splitSections(r.content).sections.length, 1);
  assert.deepEqual(r.archived, []);
});

test("applyAgentNote: cùng task + kind → THAY mục cũ và đưa lên đầu; khác kind / khác task giữ nguyên; phần người viết giữ nguyên", () => {
  let md = applyAgentNote("", section("EXC-1", "spec", "v1"), { code: "EXC-1", kind: "spec", fileName: "Spec & quyết định.md" }).content;
  md = applyAgentNote(md, section("EXC-1", "decision", "chốt"), { code: "EXC-1", kind: "decision", fileName: "Spec & quyết định.md" }).content;
  md = applyAgentNote(md, section("EXC-10", "spec", "khác việc"), { code: "EXC-10", kind: "spec", fileName: "Spec & quyết định.md" }).content;
  // người sửa tay: thêm lời mở + 1 mục riêng
  md = md.replace("\n\n## ", "\n\nGhi chú của sếp.\n\n## Mục người viết\nđừng xoá\n\n## ");
  const r = applyAgentNote(md, section("EXC-1", "spec", "v2"), { code: "EXC-1", kind: "spec", fileName: "Spec & quyết định.md" });
  const { preamble, sections } = splitSections(r.content);
  assert.match(preamble, /Ghi chú của sếp\./);
  assert.equal(sections.length, 4);
  assert.match(sections[0], /^## EXC-1 Việc EXC-1 — v2/);
  assert.equal(sections.filter((s) => s.includes("— v1")).length, 0, "mục cũ bị thay, không nhân bản");
  assert.ok(sections.some((s) => s.includes("— chốt")), "mục decision cùng việc vẫn giữ");
  assert.ok(sections.some((s) => s.startsWith("## Mục người viết")));
  assert.ok(sections.some((s) => s.includes("EXC-10")));
  // EXC-1 không khớp nhầm EXC-10
  const again = applyAgentNote(r.content, section("EXC-1", "spec", "v3"), { code: "EXC-1", kind: "spec", fileName: "Spec & quyết định.md" });
  assert.ok(splitSections(again.content).sections.some((s) => s.includes("EXC-10")));
});

test("applyAgentNote: file > ngưỡng → chuyển mục cũ nhất (cuối file) sang lưu trữ, giữ mục mới", () => {
  const big = "x".repeat(15_000);
  let md = "";
  for (let i = 1; i <= 4; i++) {
    // dựng file 4 mục to mà chưa chuyển lưu trữ (ngưỡng vô hạn)
    md = applyAgentNote(md, section(`EXC-${i}`, "test", `lần ${i}`, big), { code: `EXC-${i}`, kind: "test", fileName: "Kiểm thử.md" }, Infinity).content;
  }
  const last = applyAgentNote(md, section("EXC-5", "test", "lần 5", big), { code: "EXC-5", kind: "test", fileName: "Kiểm thử.md" });
  assert.ok(last.content.length <= NOTE_ARCHIVE_THRESHOLD);
  assert.match(splitSections(last.content).sections[0], /EXC-5/);
  assert.ok(last.archived.length >= 1);
  assert.match(last.archived[last.archived.length - 1], /EXC-1 /, "mục cũ nhất bị chuyển");
  // 1 mục duy nhất quá to vẫn giữ (không chuyển chính mục vừa ghi)
  const huge = applyAgentNote("", section("EXC-9", "test", "to", "y".repeat(3000)), { code: "EXC-9", kind: "test", fileName: "Kiểm thử.md" }, 100);
  assert.equal(huge.archived.length, 0);
});

test("mergeIntoArchive: mục chuyển sang nằm trên các mục lưu trữ cũ", () => {
  const a1 = mergeIntoArchive("", ["## EXC-2 b\n_Kiểm thử · dev · 18/11/2026_", "## EXC-1 a\n_Kiểm thử · dev · 18/11/2026_"], "Kiểm thử.md");
  assert.match(a1, /^# Lưu trữ — Kiểm thử/);
  const a2 = mergeIntoArchive(a1, ["## EXC-3 c\n_Kiểm thử · dev · 18/11/2026_"], "Kiểm thử.md");
  const order = splitSections(a2).sections.map((s) => s.split(" ")[1]);
  assert.deepEqual(order, ["EXC-3", "EXC-2", "EXC-1"]);
});

test("notesSummary: từ tiêu đề các mục mới nhất", () => {
  let md = "";
  for (const c of ["EXC-1", "EXC-2", "EXC-3", "EXC-4"]) md = applyAgentNote(md, section(c, "research", c), { code: c, kind: "research", fileName: "Nghiên cứu.md" }).content;
  const s = notesSummary(md);
  assert.match(s, /^Mới nhất: EXC-4 Việc EXC-4 — EXC-4; EXC-3/);
  assert.doesNotMatch(s, /EXC-1 /);
  assert.ok(s.length <= 300);
  assert.equal(notesSummary("# chỉ có đầu"), "");
});

test("summary: kind hợp lệ, mục '_Tổng kết · …_'; ghi lại cùng việc thay mục cũ", () => {
  assert.equal(parseNoteInput({ task: "EXC-3", kind: "summary", title: "Tổng kết", contentMd: "x" }).ok, true);
  const first = section("EXC-3", "summary", "Bản 1");
  assert.match(first, /\n_Tổng kết · dev · 18\/11\/2026_\n/);
  const target = { code: "EXC-3", kind: "summary" as const, fileName: "Tổng kết việc.md" };
  const once = applyAgentNote("", first, target).content;
  const twice = applyAgentNote(once, section("EXC-3", "summary", "Bản 2"), target).content;
  assert.equal(splitSections(twice).sections.length, 1);
  assert.match(twice, /Bản 2/);
  assert.doesNotMatch(twice, /Bản 1/);
});

test("noteSectionDates: chỉ mã có mục đúng loại (kèm ngày ghi); bỏ mục người viết tay / loại khác / tiêu đề lạ", () => {
  const md = [
    "# Tổng kết việc",
    section("EXC-3", "summary", "A"),
    section("EXC-4", "spec", "B"),
    "## EXC-5 người viết tay\nkhông có dòng loại",
    "## OS-12 Việc\n_Tổng kết · po · hôm qua_\n\nx",
    "## Ghi chú chung\n_Tổng kết · po · 01/01/2026_",
  ].join("\n\n");
  const dates = noteSectionDates(md, "summary");
  assert.deepEqual([...dates.keys()].sort(), ["EXC-3", "OS-12"]);
  assert.equal(dates.get("EXC-3"), "2026-11-18");
  assert.equal(dates.get("OS-12"), null);
  assert.deepEqual([...noteSectionDates(md, "spec").keys()], ["EXC-4"]);
  assert.equal(noteSectionDates("", "summary").size, 0);
});

// ---------- Tóm gọn phần đã cất (spec 2026-11-23 § B) ----------

const KT = { kind: "test" as const, fileName: "Kiểm thử.md" };

test("archiveDigestLine: '- <mã> <tên việc> — <tiêu đề ghi chú agent ≤ 160> (đủ ở Lưu trữ/<file>)'", () => {
  const s = section("EXC-7", "test", "Chạy thử Android", "### Kết quả\n- **Đăng nhập** chạy được trên máy ảo\n- ý thứ hai");
  assert.equal(archiveDigestLine(s, "Kiểm thử.md"), "- EXC-7 Việc EXC-7 — Chạy thử Android (đủ ở Lưu trữ/Kiểm thử.md)");
  assert.equal(archiveDigestLine(section("EXC-6", "test", "T", "### Chỉ tiêu đề"), "Kiểm thử.md"), "- EXC-6 Việc EXC-6 — T (đủ ở Lưu trữ/Kiểm thử.md)");
  const plain = section("EXC-8", "test", "Ghi", "- **Đăng nhập** chạy được\nhết");
  assert.equal(archiveDigestLine(plain, "Kiểm thử.md"), "- EXC-8 Việc EXC-8 — Ghi (đủ ở Lưu trữ/Kiểm thử.md)");
  const long = archiveDigestLine(section("EXC-9", "test", "chữ ".repeat(100).trim(), "nội dung"), "Kiểm thử.md");
  const idea = long.slice(long.indexOf(" — ") + 3, long.indexOf(" (đủ ở"));
  assert.ok(idea.length <= ARCHIVE_DIGEST_IDEA_MAX && idea.endsWith("…"));
  // mục không có nội dung → ý = tiêu đề ghi chú; mục người viết (không mã) → giữ cả tiêu đề
  assert.equal(archiveDigestLine("## EXC-3 Làm API — Chốt\n_Spec · po · 18/11/2026_", "Spec & quyết định.md"), "- EXC-3 Làm API — Chốt (đủ ở Lưu trữ/Spec & quyết định.md)");
  assert.equal(archiveDigestLine("## Ghi chú của sếp\nnhớ hỏi lại", "Kiểm thử.md"), "- Ghi chú của sếp — nhớ hỏi lại (đủ ở Lưu trữ/Kiểm thử.md)");
});

test("mergeDigestLines: dòng mới lên trên, không lặp theo mã việc (dòng mới thắng), ≤ 6000 ký tự bỏ dòng cũ nhất", () => {
  const merged = mergeDigestLines(["- EXC-1 a — cũ (đủ ở Lưu trữ/x.md)", "- EXC-2 b — y (đủ ở Lưu trữ/x.md)"], ["- EXC-3 c — z (đủ ở Lưu trữ/x.md)", "- EXC-1 a — mới (đủ ở Lưu trữ/x.md)"]);
  assert.deepEqual(merged, ["- EXC-3 c — z (đủ ở Lưu trữ/x.md)", "- EXC-1 a — mới (đủ ở Lưu trữ/x.md)", "- EXC-2 b — y (đủ ở Lưu trữ/x.md)"]);
  assert.equal(mergeDigestLines(["- EXC-10 k — q (đủ ở Lưu trữ/x.md)"], ["- EXC-1 a — w (đủ ở Lưu trữ/x.md)"]).length, 2, "EXC-1 không khớp nhầm EXC-10");
  const many = Array.from({ length: 100 }, (_, i) => `- EXC-${i} Việc ${i} — ${"ý ".repeat(60)}(đủ ở Lưu trữ/x.md)`);
  const capped = mergeDigestLines([], many);
  assert.ok(buildDigestSection(capped).length <= ARCHIVE_DIGEST_MAX_CHARS);
  assert.ok(capped.length < many.length);
  assert.deepEqual(capped, many.slice(0, capped.length), "bỏ dòng cuối (cũ nhất)");
});

test("applyAgentNote: cất mục → file chính có '## Tóm gọn phần đã cất' ở cuối, mỗi mục đã cất 1 dòng; mục tóm gọn không bị cất", () => {
  const big = "x".repeat(15_000);
  let md = "";
  const all: string[] = [];
  for (let i = 1; i <= 8; i++) {
    const r = applyAgentNote(md, section(`EXC-${i}`, "test", `lần ${i}`, `ý chính ${i}\n${big}`), { code: `EXC-${i}`, ...KT });
    md = r.content;
    all.push(...r.archived);
    const { sections } = splitSections(md);
    assert.ok(md.length <= NOTE_ARCHIVE_THRESHOLD);
    if (all.length > 0) {
      assert.ok(isDigestSection(sections[sections.length - 1]), "mục tóm gọn luôn ở cuối");
      assert.equal(sections.filter(isDigestSection).length, 1);
    }
    assert.ok(!r.archived.some(isDigestSection), "không bao giờ cất mục tóm gọn");
  }
  const digest = splitSections(md).sections.at(-1) as string;
  const lines = digest.split("\n").filter((l) => l.startsWith("- "));
  assert.equal(lines.length, all.length, "mỗi mục đã cất 1 dòng, không lặp");
  assert.match(lines[0], /^- EXC-\d+ Việc EXC-\d+ — lần \d+ \(đủ ở Lưu trữ\/Kiểm thử\.md\)$/);
  const order = lines.map((l) => Number(/EXC-(\d+)/.exec(l)?.[1]));
  assert.deepEqual(order, [...order].sort((a, b) => b - a), "mới nhất ở trên");
  assert.equal(notesSummary(md).includes("Tóm gọn"), false);
});

test("applyAgentNote: mục tóm gọn không tính là mục của việc; người kéo nó lên giữa file → đưa về cuối, dòng giữ nguyên", () => {
  const digest = buildDigestSection(["- EXC-1 Việc EXC-1 — cũ (đủ ở Lưu trữ/Kiểm thử.md)"]);
  const md = `# Kiểm thử\n\n${digest}\n\n${section("EXC-2", "test", "a")}\n`;
  const r = applyAgentNote(md, section("EXC-3", "test", "b"), { code: "EXC-3", ...KT });
  const { sections } = splitSections(r.content);
  assert.deepEqual(sections.map((s) => s.split(" ")[1]), ["EXC-3", "EXC-2", "Tóm"]);
  assert.equal(sections[2], digest);
  assert.deepEqual(r.archived, []);
  // chưa từng cất → không có mục tóm gọn
  assert.equal(applyAgentNote("", section("EXC-1", "test", "a"), { code: "EXC-1", ...KT }).content.includes("Tóm gọn"), false);
});

test("withArchiveDigest (chạy bù): dựng từ file Lưu trữ, gộp với mục có sẵn, chạy lại không đổi gì", () => {
  const archive = mergeIntoArchive("", [section("EXC-5", "test", "e", "ý 5"), section("EXC-4", "test", "d", "ý 4")], "Kiểm thử.md");
  const lines = archiveDigestLines(archive, "Kiểm thử.md");
  assert.deepEqual(lines, ["- EXC-5 Việc EXC-5 — e (đủ ở Lưu trữ/Kiểm thử.md)", "- EXC-4 Việc EXC-4 — d (đủ ở Lưu trữ/Kiểm thử.md)"]);
  const base = `# Kiểm thử\n\n${section("EXC-6", "test", "f")}\n`;
  const main = `${base}\n${buildDigestSection(["- EXC-1 Việc EXC-1 — cũ (đủ ở Lưu trữ/Kiểm thử.md)", "- EXC-4 Việc EXC-4 — bản cũ (đủ ở Lưu trữ/Kiểm thử.md)"])}\n`;
  const once = withArchiveDigest(main, lines);
  const digest = splitSections(once).sections.at(-1) as string;
  assert.deepEqual(
    digest.split("\n").filter((l) => l.startsWith("- ")).map((l) => l.split(" — ")[1]),
    ["e (đủ ở Lưu trữ/Kiểm thử.md)", "d (đủ ở Lưu trữ/Kiểm thử.md)", "cũ (đủ ở Lưu trữ/Kiểm thử.md)"],
  );
  assert.equal(withArchiveDigest(once, lines), once, "chạy lần 2: không đổi");
  assert.equal(withArchiveDigest(base, []), base, "không có gì để tóm → giữ nguyên");
  // file chính chưa có mục tóm gọn → thêm ở cuối, phần còn lại giữ nguyên
  const fresh = withArchiveDigest(base, lines);
  assert.ok(isDigestSection(splitSections(fresh).sections.at(-1) as string));
  assert.ok(fresh.startsWith(base.trim()));
  assert.equal(withArchiveDigest(fresh, lines), fresh);
});

test("archiveDigestLine: ý = tiêu đề ghi chú của agent; không có thì dòng nội dung đầu tiên, bỏ dòng chỉ là nhãn", () => {
  const sec = "## QMSDEV-56 Bổ sung GP — Tổng kết — Đơn hàng thêm Ngày cọc\n_Tổng kết · po · 21/11/2026_\n\n**Yêu cầu gốc:**\n- Đơn hàng cần đủ ngày";
  assert.equal(archiveDigestLine(sec, "Tổng kết việc.md"), "- QMSDEV-56 Bổ sung GP — Đơn hàng thêm Ngày cọc (đủ ở Lưu trữ/Tổng kết việc.md)");
  const noTitle = "## Ghi chú tay\n**Yêu cầu gốc:**\n- Đơn hàng cần đủ ngày";
  assert.equal(archiveDigestLine(noTitle, "X.md"), "- Ghi chú tay — Đơn hàng cần đủ ngày (đủ ở Lưu trữ/X.md)");
});
