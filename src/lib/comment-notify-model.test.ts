import { test } from "node:test";
import assert from "node:assert/strict";
import { commentMessage, commentSubject, mentionTitle, noticeRecipients, watcherTitle } from "./comment-notify-model";

test("subject names the item by code + title", () => {
  assert.equal(commentSubject("EXC-1466", "  Hoàn thiện   phần tab menu Spaces "), "EXC-1466 Hoàn thiện phần tab menu Spaces");
  assert.equal(commentSubject(null, "Goal quý 4"), "Goal quý 4");
  assert.equal([...commentSubject("EXC-1", "x".repeat(300))].length, "EXC-1 ".length + 120);
});

test("titles are Vietnamese and stable per item", () => {
  assert.equal(watcherTitle("Bình luận mới", "EXC-1466 Tab Spaces"), "Bình luận mới: EXC-1466 Tab Spaces");
  assert.equal(mentionTitle("Bình", "EXC-1466 Tab Spaces"), "Bình nhắc bạn: EXC-1466 Tab Spaces");
  assert.equal(commentMessage("Bình", " đã   test xong "), "Bình: đã test xong");
  assert.equal(commentMessage("Bình", ""), "Bình đã bình luận");
});

test("bot comments notify only mentions; bots never receive notices", () => {
  const botIds = new Set(["bot1"]);
  assert.deepEqual(noticeRecipients({ authorIsBot: true, watcherIds: ["u1", "bot1"], mentionedIds: ["u2", "bot1"], botIds }), {
    mentioned: ["u2"],
    watchers: [],
  });
  assert.deepEqual(noticeRecipients({ authorIsBot: false, watcherIds: ["u1", "bot1"], mentionedIds: [], botIds }), {
    mentioned: [],
    watchers: ["u1"],
  });
});
