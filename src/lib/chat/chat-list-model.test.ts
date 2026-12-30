import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildChatList,
  filterChatList,
  formatListTime,
  humanPeople,
  isDeletedProjectChannel,
  isHiddenByUser,
  laterHiddenAt,
  peopleToStart,
  personMatchesQuery,
  personSearchKeywords,
  searchKey,
  toChatListPerson,
  type ChatListChannel,
  type ChatListLastMessage,
} from "./chat-list-model";

const me = { id: "me", name: "Tôi", role: "DEV" };
const an = { id: "an", name: "Thiên An", role: "ADMIN" };
const bot = { id: "bot", name: "Agent Dev", role: "SYSTEM" };

const dm = (id: string, other: { id: string; name: string; role: string }, updatedAt = "2026-12-01T00:00:00Z"): ChatListChannel => ({
  id,
  name: null,
  type: "DM",
  updatedAt,
  members: [{ user: me }, { user: other }],
});
const channel = (id: string, name: string, extra: Partial<ChatListChannel> = {}): ChatListChannel => ({
  id,
  name,
  type: "PRIVATE",
  updatedAt: "2026-12-01T00:00:00Z",
  members: [{ user: me }],
  ...extra,
});
const last = (id: string, createdAt: string, authorId = "an"): ChatListLastMessage => ({
  id,
  authorId,
  authorName: "Thiên An",
  preview: "xin chào",
  createdAt,
});

describe("isDeletedProjectChannel", () => {
  it("kênh dự án đã xoá (không còn projectId) → true", () => {
    assert.equal(isDeletedProjectChannel({ type: "PRIVATE", kind: "project", projectId: null, projectName: "Ecommerce" }), true);
    assert.equal(isDeletedProjectChannel({ type: "PRIVATE", kind: "company", projectId: null, projectName: "Ecommerce" }), true);
  });
  it("kênh dự án còn dự án / kênh công ty / DM → false", () => {
    assert.equal(isDeletedProjectChannel({ type: "PRIVATE", kind: "project", projectId: "p1", projectName: null }), false);
    assert.equal(isDeletedProjectChannel({ type: "PUBLIC", kind: "company", projectId: null, projectName: null }), false);
    assert.equal(isDeletedProjectChannel({ type: "DM", kind: "project", projectId: null, projectName: "x" }), false);
  });
});

describe("buildChatList", () => {
  const channels = [
    channel("c-company", "Chung", { type: "PUBLIC" }),
    channel("c-project", "Ecommerce", { kind: "project", projectId: "p1" }),
    channel("c-deleted", "Set up Ecommerce", { kind: "project", projectId: null, projectName: "Set up Ecommerce" }),
    dm("d-an", an),
    dm("d-bot", bot),
  ];
  const lastMessages = {
    "c-company": last("m1", "2026-12-23T01:00:00Z"),
    "d-an": last("m2", "2026-12-23T05:00:00Z"),
    "c-deleted": last("m3", "2026-12-23T09:00:00Z"),
  };

  it("gộp kênh + tin riêng, ẩn kênh dự án đã xoá và tin riêng với bot, mới nhất lên đầu", () => {
    const items = buildChatList(channels, lastMessages, "me");
    assert.deepEqual(items.map((i) => i.id), ["d-an", "c-company", "c-project"]);
    assert.equal(items[0].kind, "dm");
    assert.equal(items[0].title, "Thiên An");
    assert.equal(items[0].peer?.id, "an");
    assert.equal(items[2].lastMessage, null);
  });

  it("hội thoại bị ẩn vẫn hiện khi đang mở hoặc còn tin chưa đọc", () => {
    assert.ok(buildChatList(channels, lastMessages, "me", { activeId: "c-deleted" }).some((i) => i.id === "c-deleted"));
    assert.ok(buildChatList(channels, lastMessages, "me", { unread: { "d-bot": 2 } }).some((i) => i.id === "d-bot"));
  });

  it("tin riêng không có người kia (dữ liệu thiếu) → bỏ", () => {
    const self: ChatListChannel = { id: "d-self", name: null, type: "DM", members: [{ user: me }] };
    assert.deepEqual(buildChatList([self], {}, "me"), []);
  });

  it("cùng mốc → xếp theo tên", () => {
    const items = buildChatList([channel("b", "Bê"), channel("a", "An")], {}, "me");
    assert.deepEqual(items.map((i) => i.id), ["a", "b"]);
  });
});

describe("OGS-393 — người xem tự ẩn hội thoại", () => {
  it("isHiddenByUser: ẩn khi mốc ẩn ≥ tin mới nhất; có tin mới hơn → hiện lại; chưa ẩn → hiện", () => {
    assert.equal(isHiddenByUser(null, "2026-12-30T01:00:00Z"), false);
    assert.equal(isHiddenByUser(undefined, null), false);
    assert.equal(isHiddenByUser("2026-12-30T02:00:00Z", "2026-12-30T01:00:00Z"), true);
    assert.equal(isHiddenByUser("2026-12-30T02:00:00Z", "2026-12-30T02:00:00Z"), true);
    assert.equal(isHiddenByUser("2026-12-30T02:00:00Z", "2026-12-30T02:00:00.001Z"), false);
    assert.equal(isHiddenByUser(new Date("2026-12-30T02:00:00Z"), null), true, "chưa có tin nào → vẫn ẩn");
    assert.equal(isHiddenByUser("không phải ngày", null), false, "mốc hỏng → coi như không ẩn");
  });

  const hiddenAt = "2026-12-30T02:00:00Z";
  const channels = [
    channel("c-team", "Đội Dev", { hiddenAt }),
    dm("d-an", an),
    { ...dm("d-binh", { id: "binh", name: "Bình", role: "DEV" }), hiddenAt },
    channel("c-empty", "Nhóm trống", { hiddenAt }),
  ];
  const before = {
    "c-team": last("m1", "2026-12-30T01:00:00Z"),
    "d-an": last("m2", "2026-12-30T01:30:00Z"),
    "d-binh": last("m3", "2026-12-30T01:45:00Z"),
  };

  it("hội thoại đã ẩn (cá nhân + nhóm, kể cả chưa có tin) biến khỏi danh sách; hội thoại khác giữ nguyên", () => {
    assert.deepEqual(buildChatList(channels, before, "me").map((i) => i.id), ["d-an"]);
  });

  it("có tin mới hơn mốc ẩn → hiện lại, xếp theo tin mới", () => {
    const after = { ...before, "c-team": last("m4", "2026-12-30T03:00:00Z") };
    assert.deepEqual(buildChatList(channels, after, "me").map((i) => i.id), ["c-team", "d-an"]);
  });

  it("đang mở hoặc còn chưa đọc → vẫn hiện (như hội thoại ẩn theo luật)", () => {
    assert.ok(buildChatList(channels, before, "me", { activeId: "c-team" }).some((i) => i.id === "c-team"));
    assert.ok(buildChatList(channels, before, "me", { unread: { "d-binh": 1 } }).some((i) => i.id === "d-binh"));
  });

  it("laterHiddenAt: lấy mốc ẩn mới hơn (bản server + bản vừa ẩn ở trình duyệt)", () => {
    assert.equal(laterHiddenAt(null, null), null);
    assert.equal(laterHiddenAt(null, hiddenAt), hiddenAt);
    assert.equal(laterHiddenAt(hiddenAt, undefined), hiddenAt);
    assert.equal(laterHiddenAt("2026-12-30T01:00:00Z", hiddenAt), hiddenAt);
    assert.equal(laterHiddenAt(hiddenAt, "2026-12-30T01:00:00Z"), hiddenAt);
  });

  it("tin nhắn riêng đã ẩn → người đó vẫn tìm được để mở lại; có tin mới (đang hiện) → không gợi ý trùng", () => {
    const people = [{ id: "binh", name: "Bình", role: "DEV", online: false }];
    assert.deepEqual(peopleToStart(people, channels, "me", "binh", before).map((p) => p.id), ["binh"]);
    const after = { ...before, "d-binh": last("m5", "2026-12-30T04:00:00Z") };
    assert.deepEqual(peopleToStart(people, channels, "me", "binh", after), []);
  });
});

describe("filterChatList", () => {
  const items = buildChatList([channel("c1", "Dự án Thắng"), dm("d1", an)], {}, "me");
  it("tab Kênh / Cá nhân", () => {
    assert.deepEqual(filterChatList(items, "channels", "").map((i) => i.id), ["c1"]);
    assert.deepEqual(filterChatList(items, "people", "").map((i) => i.id), ["d1"]);
    assert.equal(filterChatList(items, "all", "").length, 2);
  });
  it("tìm không phân biệt hoa thường / dấu", () => {
    assert.deepEqual(filterChatList(items, "all", "thang").map((i) => i.id), ["c1"]);
    assert.deepEqual(filterChatList(items, "all", "THIEN").map((i) => i.id), ["d1"]);
    assert.equal(searchKey("  Đỗ   Ánh "), "do anh");
  });
});

describe("peopleToStart / humanPeople", () => {
  const people = [
    { id: "me", name: "Tôi", role: "DEV", online: true },
    { id: "an", name: "Thiên An", role: "ADMIN", online: false },
    { id: "binh", name: "Bình", role: "DEV", online: false },
    { id: "thao", name: "Thảo", role: "QA", online: true },
    { id: "bot", name: "Agent Tester", role: "SYSTEM", online: true },
  ];
  it("ô tìm trống → không gợi ý", () => {
    assert.deepEqual(peopleToStart(people, [], "me", " "), []);
  });
  it("bỏ mình, bot, người đã có tin riêng; online trước", () => {
    const res = peopleToStart(people, [dm("d-an", an)], "me", "th");
    assert.deepEqual(res.map((p) => p.id), ["thao"]);
    assert.deepEqual(peopleToStart(people, [], "me", "t").map((p) => p.id), ["thao", "an"]);
  });
  it("hộp Tin nhắn mới: chỉ người thật, theo tên", () => {
    assert.deepEqual(humanPeople(people, "me").map((p) => p.id), ["binh", "thao", "an"]);
  });
});

describe("OGS-232 · người tạo từ Nhân sự hiện ở Tin nhắn mới, tìm được theo tên", () => {
  // Tài khoản có sẵn "Ngọc Toàn" (vai cũ Operation, chưa đăng nhập) được wizard Nhân sự gắn vào hồ sơ "Nguyễn Ngọc Toàn".
  const toan = toChatListPerson({ id: "toan", name: "Ngọc Toàn", role: "OPERATION", online: false, avatarUrl: null, profileName: "Nguyễn Ngọc Toàn" });
  const people = [
    { id: "me", name: "Tôi", role: "DEV", online: true },
    toan,
    { id: "moi", name: "Lê Văn Mới", role: "DEV", online: false },
    { id: "rong", name: "Không Vai", role: "", online: false },
    { id: "bot", name: "Agent Dev", role: "SYSTEM", online: true },
  ];
  it("mọi tài khoản không phải bot đều hiện (vai cũ, vai rỗng, chưa đăng nhập); bot + chính mình thì không", () => {
    assert.deepEqual(humanPeople(people, "me").map((p) => p.id).sort(), ["moi", "rong", "toan"]);
  });
  it("tìm theo tên tài khoản hoặc họ tên hồ sơ, có dấu / không dấu", () => {
    for (const q of ["Toàn", "toan", "Nguyễn Ngọc Toàn", "nguyen ngoc", "NGOC TOAN"]) assert.ok(personMatchesQuery(toan, q), q);
    assert.equal(personMatchesQuery(toan, "Thảo"), false);
    assert.deepEqual(peopleToStart(people, [], "me", "nguyen").map((p) => p.id), ["toan"]);
  });
  it("chữ tìm thêm cho ô chọn = họ tên hồ sơ khi khác tên tài khoản", () => {
    assert.equal(personSearchKeywords(toan), "Nguyễn Ngọc Toàn");
    assert.equal(personSearchKeywords({ name: "Lê Văn Mới", profileName: "Le Van Moi" }), undefined);
    assert.equal(personSearchKeywords({ name: "Bình", profileName: null }), undefined);
  });
  it("dòng chưa có họ tên hồ sơ (cache cũ / không có hồ sơ) → profileName null", () => {
    assert.equal(toChatListPerson({ id: "x", name: null, role: null, online: true, avatarUrl: null }).profileName, null);
  });
});

describe("formatListTime (giờ Việt Nam)", () => {
  const now = new Date("2026-12-23T10:00:00+07:00"); // Thứ 4
  it("hôm nay → giờ", () => {
    assert.equal(formatListTime("2026-12-23T08:05:00+07:00", now, "vi", "Hôm qua"), "08:05");
  });
  it("hôm qua → chữ", () => {
    assert.equal(formatListTime("2026-12-22T23:59:00+07:00", now, "vi", "Hôm qua"), "Hôm qua");
  });
  it("trong tuần → thứ", () => {
    assert.equal(formatListTime("2026-12-20T09:00:00+07:00", now, "vi", "Hôm qua"), "CN");
    assert.equal(formatListTime("2026-12-20T09:00:00+07:00", now, "en", "Yesterday"), "Sun");
  });
  it("cùng năm → ngày/tháng; khác năm → kèm năm", () => {
    assert.equal(formatListTime("2026-12-01T09:00:00+07:00", now, "vi", "Hôm qua"), "01/12");
    assert.equal(formatListTime("2025-03-09T09:00:00+07:00", now, "vi", "Hôm qua"), "09/03/25");
    assert.equal(formatListTime("2025-03-09T09:00:00+07:00", now, "en", "Yesterday"), "Mar 9, 25");
  });
});
