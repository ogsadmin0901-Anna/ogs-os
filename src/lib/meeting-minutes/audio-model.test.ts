import { test } from "node:test";
import assert from "node:assert/strict";
import { audioTypeOf, buildAudioKey, isAudioKeyOf } from "./audio-model";

const HEX = "0123456789abcdef0123456789abcdef";

test("kiểu file trình duyệt ghi → đuôi + Content-Type", () => {
  assert.deepEqual(audioTypeOf("audio/webm;codecs=opus"), { ext: "webm", mime: "audio/webm" });
  assert.deepEqual(audioTypeOf("audio/mp4"), { ext: "m4a", mime: "audio/mp4" });
  assert.deepEqual(audioTypeOf("AUDIO/OGG; codecs=opus"), { ext: "ogg", mime: "audio/ogg" });
  assert.equal(audioTypeOf("video/webm"), null);
  assert.equal(audioTypeOf("text/html"), null);
});

test("key R2 chỉ nhận đúng lần ghi, đúng dạng", () => {
  const key = buildAudioKey("rec1", "webm", 1766280000000, HEX);
  assert.equal(key, `meeting-recordings/rec1/1766280000000-${HEX}.webm`);
  assert.ok(isAudioKeyOf("rec1", key));
  assert.ok(!isAudioKeyOf("rec2", key));
  assert.ok(!isAudioKeyOf("rec1", `meeting-recordings/rec1/../rec2/1766280000000-${HEX}.webm`));
  assert.ok(!isAudioKeyOf("rec1", `meeting-recordings/rec1/1766280000000-${HEX}.html`));
  assert.ok(!isAudioKeyOf("rec1", 123));
});
