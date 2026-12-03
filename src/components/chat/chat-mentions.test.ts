import { test } from "node:test";
import assert from "node:assert/strict";
import { mentionQuery, searchMentionUsers, splitMentions } from "./chat-mentions";

const mentions = (s: string) => splitMentions(s).filter((p) => p.kind !== "text").map((p) => p.text);

test("tên tiếng Việt có dấu: chỉ các chữ viết hoa liền nhau sau @ là mention", () => {
  assert.deepEqual(splitMentions("@Lê Thanh Bình anh chưa thêm đủ vào nhóm chat thì phải"), [
    { kind: "mention", text: "@Lê Thanh Bình" },
    { kind: "text", text: " anh chưa thêm đủ vào nhóm chat thì phải" },
  ]);
  assert.deepEqual(mentions("nhờ @Đặng Trần Thắng và @Nguyễn Văn Quyên xem"), ["@Đặng Trần Thắng", "@Nguyễn Văn Quyên"]);
});

test("@all / @everyone / @channel là nhắc cả kênh; tên thường lấy 1 từ", () => {
  assert.deepEqual(splitMentions("@all họp lúc 3h").map((p) => p.kind), ["all", "text"]);
  assert.deepEqual(mentions("hỏi @admin nhé"), ["@admin"]);
});

test("không có @ / email / @ cuối câu → không tô", () => {
  assert.deepEqual(splitMentions("chào cả nhà"), [{ kind: "text", text: "chào cả nhà" }]);
  assert.deepEqual(mentions("gửi về a@gmail.com nhé"), []);
  assert.deepEqual(mentions("ai đó @ giúp"), []);
});

test("dấu câu sau tên không bị tô", () => {
  assert.deepEqual(mentions("@Lê Thanh Bình, xem giúp"), ["@Lê Thanh Bình"]);
});

const people = [
  { id: "1", name: "Lê Quốc Đạt" },
  { id: "2", name: "Đặng Trần Thắng" },
  { id: "3", name: "Nguyễn Văn Quyên" },
  { id: "4", name: "Đỗ Thị Dung" },
  { id: "5", name: null },
];
const names = (q: string) => searchMentionUsers(people, q).map((u) => u.name);

test("@dat tìm ra Lê Quốc Đạt: không cần dấu, khớp đầu bất kỳ chữ nào trong tên", () => {
  assert.deepEqual(names("dat"), ["Lê Quốc Đạt"]);
  assert.deepEqual(names("Đạt"), ["Lê Quốc Đạt"]);
  assert.deepEqual(names("quoc"), ["Lê Quốc Đạt"]);
  assert.deepEqual(names("thang"), ["Đặng Trần Thắng"]);
  assert.deepEqual(names("quocdat"), ["Lê Quốc Đạt"]);
});

test("gợi ý: người có TÊN (chữ cuối) khớp đứng trước, rồi tới họ / tên đệm", () => {
  // "d": Dung + Đạt có tên bắt đầu bằng d → trước; Đặng, Đỗ chỉ khớp ở họ → sau.
  assert.deepEqual(names("d"), ["Lê Quốc Đạt", "Đỗ Thị Dung", "Đặng Trần Thắng"]);
  assert.deepEqual(names("").length, 4, "chỉ gõ @ → mọi người có tên");
  assert.deepEqual(names("xyz"), []);
  assert.deepEqual(searchMentionUsers([{ name: "Admin (demo)" }], "demo").length, 1, "chữ trong ngoặc vẫn là một chữ");
});

test("mentionQuery: lấy chữ đang gõ sau @ (có dấu tiếng Việt), không mở khi @ nằm giữa chữ", () => {
  assert.equal(mentionQuery("nhờ @Đạ"), "Đạ");
  assert.equal(mentionQuery("@"), "");
  assert.equal(mentionQuery("hỏi @dat"), "dat");
  assert.equal(mentionQuery("mail a@b"), null);
  assert.equal(mentionQuery("@dat ơi"), null);
  assert.equal(mentionQuery("không có"), null);
});
