import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assertNoSecret,
  BOT_EDIT_FORBIDDEN,
  botCanSee,
  botCreatePolicy,
  canSupersede,
  fileNameFromKey,
  findSecret,
  MemoryForbiddenError,
  MemoryInputError,
  memoryObjectKey,
  normalizeRole,
  normalizeRoles,
  normalizeTag,
  parseContextParams,
  parseCreateMemory,
  parseMemoryFileLinks,
  parseSearchMemory,
  parseUpdateMemory,
  publicR2Key,
  roleMatchValues,
  SEARCH_LIMIT_MAX,
  titleKey,
} from "./memory-model";

const R2 = "https://cdn.example.com";

test("parseCreateMemory: chuẩn hoá space / tags / roles / kind, mặc định ACTIVE + NOTE", () => {
  const m = parseCreateMemory({
    space: "exc",
    repo: "arena-qms",
    roles: ["Dev", "dev", " tester "],
    title: "  Giờ hiển thị trong bình luận ",
    content: "Cộng 7 giờ\r\nso với API",
    tags: "Thời gian, UTC+7, thời gian",
    task: "exc-905",
  });
  assert.equal(m.space, "EXC");
  assert.equal(m.repo, "arena-qms");
  assert.deepEqual(m.roles, ["dev", "tester"]);
  assert.deepEqual(m.tags, ["thoi-gian", "utc+7"]);
  assert.equal(m.title, "Giờ hiển thị trong bình luận");
  assert.equal(m.content, "Cộng 7 giờ\nso với API");
  assert.equal(m.task, "EXC-905");
  assert.equal(m.kind, "NOTE");
  assert.equal(m.status, "ACTIVE");
  assert.equal(m.supersedes, null);
  assert.deepEqual(m.files, []);
});

test("parseCreateMemory: báo lỗi rõ khi thiếu / sai trường", () => {
  const bad = (body: unknown, re: RegExp) => assert.throws(() => parseCreateMemory(body), (e: unknown) => e instanceof MemoryInputError && re.test(e.message));
  bad({ content: "x" }, /title/);
  bad({ title: "x" }, /content/);
  bad({ title: "x", content: "y", kind: "BUG" }, /kind/);
  bad({ title: "x", content: "y", status: "ARCHIVED" }, /ARCHIVED/);
  bad({ title: "x", content: "y", space: "E X" }, /space/);
  bad({ title: "x", content: "y", task: "EXC905" }, /KEY-12/);
  bad({ title: "x", content: "y", repo: "../etc" }, /repo/);
  bad({ title: "x".repeat(201), content: "y" }, /200/);
  bad({ title: "x", content: "y", tags: Array.from({ length: 11 }, (_, i) => `t${i}`) }, /tags/);
  bad({ title: "x", content: "y", expiresInDays: 0 }, /expiresInDays/);
  bad({ title: "x", content: "y", supersedes: { in: ["a"] } }, /supersedes/);
  bad([], /JSON object/);
});

test("parseCreateMemory: files nhận chuỗi hoặc { url, caption }, tối đa 10", () => {
  const m = parseCreateMemory({ title: "x", content: "y", files: [`${R2}/a.png`, { url: `${R2}/b.png`, caption: " lỗi nút " }] });
  assert.deepEqual(m.files, [
    { url: `${R2}/a.png`, caption: null },
    { url: `${R2}/b.png`, caption: "lỗi nút" },
  ]);
  assert.throws(() => parseCreateMemory({ title: "x", content: "y", files: Array(11).fill(`${R2}/a.png`) }), /10/);
  assert.deepEqual(parseMemoryFileLinks({ url: `${R2}/c.png` }), [{ url: `${R2}/c.png`, caption: null }]);
  assert.throws(() => parseMemoryFileLinks({}), /url/);
});

test("parseUpdateMemory: chỉ trường có mặt; null xoá summary / repo; không đổi space", () => {
  assert.deepEqual(parseUpdateMemory({ status: "archived" }), { status: "ARCHIVED" });
  assert.deepEqual(parseUpdateMemory({ summary: null, repo: "", expiresInDays: null }), { summary: null, repo: null, expiresInDays: null });
  assert.throws(() => parseUpdateMemory({}), /Không có trường/);
  assert.throws(() => parseUpdateMemory({ space: "ABC" }), /space/);
  assert.throws(() => parseUpdateMemory({ title: "" }), /title/);
});

test("parseSearchMemory: giới hạn limit, chuẩn hoá vai / tag, q rỗng = null", () => {
  const s = parseSearchMemory(new URLSearchParams({ q: "  ", space: "exc", role: "DEV", tag: "Thời gian", limit: "999" }));
  assert.equal(s.q, null);
  assert.equal(s.space, "EXC");
  assert.equal(s.role, "dev");
  assert.equal(s.tag, "thoi-gian");
  assert.equal(s.limit, SEARCH_LIMIT_MAX);
  assert.equal(parseSearchMemory(new URLSearchParams()).limit, 10);
  assert.throws(() => parseSearchMemory(new URLSearchParams({ limit: "-1" })), /limit/);
  assert.throws(() => parseSearchMemory(new URLSearchParams({ kind: "xyz" })), /kind/);
});

test("normalizeTag / normalizeRole / titleKey", () => {
  assert.equal(normalizeTag("  Đồng bộ  dữ liệu!! "), "dong-bo-du-lieu");
  assert.equal(normalizeTag("---"), "");
  assert.equal(normalizeRole(" UI/UX "), "uiux");
  assert.equal(titleKey("  Giờ   Hiển thị "), titleKey("gio hien thi"));
});

test("findSecret: chặn token / mật khẩu / chuỗi kết nối, cho qua chữ thường", () => {
  assert.equal(findSecret("token là qmsa_abcdefghijklmnop"), "token agent QMS");
  assert.equal(findSecret("postgresql://user:p4ss@1.2.3.4:5432/db"), "chuỗi kết nối có mật khẩu");
  assert.equal(findSecret("Mật khẩu: hunter2xyz"), "mật khẩu / secret");
  assert.equal(findSecret("-----BEGIN RSA PRIVATE KEY-----"), "khoá bí mật");
  assert.equal(findSecret("Giờ hiển thị phải cộng 7 so với API; mật khẩu do người dùng tự đặt"), null);
  assert.throws(() => assertNoSecret(["ok", "sk-ant-abcdefghijklmnopqrstuvwxyz"]), /API key/);
  assert.doesNotThrow(() => assertNoSecret([null, undefined, "bình thường"]));
});

test("publicR2Key: chỉ nhận file công khai trên R2 của QMS", () => {
  assert.equal(publicR2Key(`${R2}/tasks/abc-123-anh.png`, R2), "tasks/abc-123-anh.png");
  assert.equal(publicR2Key(`${R2}/tasks/abc-123-anh.png`, `${R2}/`), "tasks/abc-123-anh.png");
  assert.equal(publicR2Key("https://evil.com/tasks/a.png", R2), null);
  assert.equal(publicR2Key(`${R2}.evil.com/a.png`, R2), null);
  assert.equal(publicR2Key(`${R2}/chat/c1/123-a.png`, R2), null);
  assert.equal(publicR2Key(`${R2}/tasks/../secret`, R2), null);
  assert.equal(publicR2Key(`${R2}/tasks/a.png?x=1`, R2), null);
  assert.equal(publicR2Key(`${R2}/a.png`, ""), null);
});

test("fileNameFromKey / memoryObjectKey", () => {
  assert.equal(fileNameFromKey("tasks/z5ojon4ks4menbfhhgghxeuo-1762650000000-man-hinh.png"), "man-hinh.png");
  assert.equal(fileNameFromKey("products/anh%20dep.webp"), "anh dep.webp");
  assert.equal(memoryObjectKey("m1", "a.png", 5), "agent-memory/m1-5-a.png");
});

// ---------- Vai (pm → po) ----------

test("normalizeRole / normalizeRoles / roleMatchValues: pm (tên cũ) = po", () => {
  assert.equal(normalizeRole("PM"), "po");
  assert.equal(normalizeRole(" po "), "po");
  assert.deepEqual(normalizeRoles(["PM", "po", " Dev ", "", "dev"]), ["po", "dev"]);
  assert.deepEqual(parseCreateMemory({ title: "x", content: "y", roles: ["pm", "PO"] }).roles, ["po"]);
  assert.equal(parseSearchMemory(new URLSearchParams({ role: "pm" })).role, "po");
  // Dữ liệu cũ còn lưu "pm" vẫn khớp khi lọc theo po.
  assert.deepEqual(roleMatchValues("pm"), ["po", "pm"]);
  assert.deepEqual(roleMatchValues("dev"), ["dev"]);
});

// ---------- Luật bot (mọi token agent, kể cả bot vai trò ADMIN) ----------

test("botCreatePolicy: bot chỉ ghi nháp trong space — thiếu space → 403", () => {
  assert.throws(
    () => botCreatePolicy({ status: "ACTIVE", spaceKey: null }),
    (e: unknown) => e instanceof MemoryForbiddenError && /chỉ ghi nháp trong space/.test(e.message),
  );
  assert.throws(() => botCreatePolicy({ status: undefined, spaceKey: "" }), MemoryForbiddenError);
  assert.deepEqual(botCreatePolicy({ status: undefined, spaceKey: "EXC" }), { status: "DRAFT", spaceKey: "EXC" });
});

test("botCreatePolicy: bot gửi status ACTIVE (vd bot ADMIN) vẫn bị ép DRAFT", () => {
  assert.equal(botCreatePolicy({ status: "ACTIVE", spaceKey: "EXC" }).status, "DRAFT");
  // Body thật đi qua parseCreateMemory (mặc định ACTIVE khi không gửi status) rồi mới tới luật bot.
  for (const body of [{ space: "exc", title: "x", content: "y", status: "ACTIVE" }, { space: "exc", title: "x", content: "y" }]) {
    const input = parseCreateMemory(body);
    assert.equal(botCreatePolicy({ status: input.status, spaceKey: input.space }).status, "DRAFT");
  }
});

test("BOT_EDIT_FORBIDDEN: câu 403 cho PATCH /memory/<id> và /files", () => {
  assert.match(BOT_EDIT_FORBIDDEN, /^Bot không sửa \/ duyệt \/ gắn ảnh/);
  assert.match(BOT_EDIT_FORBIDDEN, /supersedes/);
});

test("canSupersede: bản nháp thay cho mục cùng space hoặc mục dùng chung", () => {
  assert.equal(canSupersede(null, "s1"), true);
  assert.equal(canSupersede("s1", "s1"), true);
  assert.equal(canSupersede("s2", "s1"), false);
});

test("botCanSee: bot chỉ thấy mục ACTIVE chưa hết hạn", () => {
  const now = new Date("2026-11-10T00:00:00Z");
  assert.equal(botCanSee({ status: "ACTIVE", expiresAt: null }, now), true);
  assert.equal(botCanSee({ status: "ACTIVE", expiresAt: new Date("2026-11-11T00:00:00Z") }, now), true);
  assert.equal(botCanSee({ status: "ACTIVE", expiresAt: now }, now), false);
  assert.equal(botCanSee({ status: "DRAFT", expiresAt: null }, now), false);
  assert.equal(botCanSee({ status: "ARCHIVED", expiresAt: null }, now), false);
});

// ---------- GET /memory/context ----------

test("parseContextParams: vai bắt buộc + thuộc 6 vai, task hoặc project", () => {
  const p = (q: Record<string, string>) => parseContextParams(new URLSearchParams(q));
  assert.deepEqual(p({ role: "PM", space: "exc", task: "exc-12" }), { role: "po", space: "EXC", task: "EXC-12", project: null });
  assert.deepEqual(p({ role: "dev", project: "cmabc123" }), { role: "dev", space: null, task: null, project: "cmabc123" });
  assert.deepEqual(p({ role: "tester" }), { role: "tester", space: null, task: null, project: null });
  const bad = (q: Record<string, string>, re: RegExp) =>
    assert.throws(() => p(q), (e: unknown) => e instanceof MemoryInputError && re.test(e.message));
  bad({}, /role/);
  bad({ role: "boss" }, /role/);
  bad({ role: "dev", task: "EXC12" }, /KEY-12/);
  bad({ role: "dev", task: "EXC-1", project: "cmabc123" }, /task hoặc project/);
  bad({ role: "dev", project: "../x" }, /project/);
});
