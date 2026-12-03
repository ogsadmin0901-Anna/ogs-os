import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AGENT_VIDEO_MAX_BYTES,
  headProblem,
  parseVideoCompleteRequest,
  parseVideoUploadRequest,
  videoKeyExt,
  videoObjectKey,
  videoSignatureOk,
} from "./video-upload-model";

const WI = "cmabc123def456ghi789jkl0";
const HEX = "0123456789abcdef0123456789abcdef";

test("AGENT_VIDEO_MAX_BYTES = 500 MB (trần an toàn, lớn hơn hẳn 25 MB của upload multipart)", () => {
  assert.equal(AGENT_VIDEO_MAX_BYTES, 500 * 1024 * 1024);
});

test("parseVideoUploadRequest: webm / mp4 đúng đuôi + dung lượng hợp lệ", () => {
  const ok = parseVideoUploadRequest({ fileName: "video-2026-11-21T04-12-33-123Z.webm", fileSize: 30 * 1024 * 1024, mimeType: "video/webm" });
  assert.deepEqual(ok, { ok: true, value: { fileName: "video-2026-11-21T04-12-33-123Z.webm", ext: "webm", mimeType: "video/webm", fileSize: 30 * 1024 * 1024 } });
  const mp4 = parseVideoUploadRequest({ fileName: "android-1.mp4", fileSize: 1, mimeType: "video/mp4" });
  assert.equal(mp4.ok, true);
});

test("parseVideoUploadRequest: chặn loại khác, đuôi lệch mime, dung lượng sai / quá trần", () => {
  const bad = (body: unknown) => {
    const r = parseVideoUploadRequest(body);
    assert.equal(r.ok, false, JSON.stringify(body));
    return r.ok ? 0 : r.status;
  };
  assert.equal(bad({ fileName: "a.mov", fileSize: 10, mimeType: "video/quicktime" }), 415);
  assert.equal(bad({ fileName: "a.html", fileSize: 10, mimeType: "text/html" }), 415);
  assert.equal(bad({ fileName: "a.mp4", fileSize: 10, mimeType: "video/webm" }), 415);
  assert.equal(bad({ fileName: "a.webm", fileSize: 10, mimeType: "video/mp4" }), 415);
  assert.equal(bad({ fileName: "a.webm", fileSize: 0, mimeType: "video/webm" }), 400);
  assert.equal(bad({ fileName: "a.webm", fileSize: 1.5, mimeType: "video/webm" }), 400);
  assert.equal(bad({ fileName: "a.webm", fileSize: "10", mimeType: "video/webm" }), 400);
  assert.equal(bad({ fileName: "a.webm", fileSize: AGENT_VIDEO_MAX_BYTES + 1, mimeType: "video/webm" }), 413);
  assert.equal(bad({ fileSize: 10, mimeType: "video/webm" }), 400);
  assert.equal(bad(null), 400);
  // Đúng trần vẫn nhận.
  assert.equal(parseVideoUploadRequest({ fileName: "a.webm", fileSize: AGENT_VIDEO_MAX_BYTES, mimeType: "video/webm" }).ok, true);
});

test("parseVideoUploadRequest: tên có đường dẫn / ký tự điều khiển → chỉ giữ tên file", () => {
  const r = parseVideoUploadRequest({ fileName: "../../etc/x\u0000.webm", fileSize: 5, mimeType: "video/webm" });
  assert.ok(r.ok);
  if (r.ok) assert.equal(r.value.fileName, "x.webm");
});

test("videoObjectKey: tasks/<id>-<ms>-<32 hex>-<tên an toàn>; videoKeyExt nhận lại đúng key của đúng việc", () => {
  const key = videoObjectKey(WI, 1763700000000, HEX, "video-1.webm");
  assert.equal(key, `tasks/${WI}-1763700000000-${HEX}-video-1.webm`);
  assert.equal(videoKeyExt(WI, key), "webm");
  assert.equal(videoKeyExt(WI, videoObjectKey(WI, 1763700000000, HEX, "android-1.mp4")), "mp4");
});

test("videoKeyExt: key của việc khác / thư mục khác / thiếu phần ngẫu nhiên / đuôi lạ / có .. → null", () => {
  assert.equal(videoKeyExt("other", `tasks/${WI}-1763700000000-${HEX}-v.webm`), null);
  assert.equal(videoKeyExt(WI, `chat/${WI}-1763700000000-${HEX}-v.webm`), null);
  assert.equal(videoKeyExt(WI, `tasks/${WI}-1763700000000-v.webm`), null);
  assert.equal(videoKeyExt(WI, `tasks/${WI}-1763700000000-${HEX}-v.html`), null);
  assert.equal(videoKeyExt(WI, `tasks/${WI}-1763700000000-${HEX}-../x.webm`), null);
  assert.equal(videoKeyExt(WI, `tasks/${WI}-1763700000000-${HEX.toUpperCase()}-v.webm`), null);
  assert.equal(videoKeyExt(WI, 42), null);
});

test("parseVideoCompleteRequest: cần key + fileName dạng chuỗi", () => {
  assert.deepEqual(parseVideoCompleteRequest({ key: "tasks/x", fileName: "v.webm" }), { ok: true, value: { key: "tasks/x", fileName: "v.webm" } });
  assert.equal(parseVideoCompleteRequest({ key: "tasks/x" }).ok, false);
  assert.equal(parseVideoCompleteRequest({ key: 1, fileName: "v.webm" }).ok, false);
  assert.equal(parseVideoCompleteRequest({ key: "x".repeat(600), fileName: "v.webm" }).ok, false);
});

test("videoSignatureOk: webm = EBML + DocType webm; mp4 = ftyp ở byte 4", () => {
  const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0x82, 0x84]), Buffer.from("webm"), Buffer.alloc(20)]);
  const mkv = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x88]), Buffer.from("matroska"), Buffer.alloc(20)]);
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from("ftypisom"), Buffer.alloc(20)]);
  assert.equal(videoSignatureOk("video/webm", webm), true);
  assert.equal(videoSignatureOk("video/webm", mkv), false);
  assert.equal(videoSignatureOk("video/webm", mp4), false);
  assert.equal(videoSignatureOk("video/mp4", mp4), true);
  assert.equal(videoSignatureOk("video/mp4", webm), false);
  assert.equal(videoSignatureOk("video/mp4", Buffer.from("<html><script>")), false);
  assert.equal(videoSignatureOk("text/html", Buffer.from("<html>")), false);
});

test("headProblem: object phải tồn tại, đúng người tải, đúng loại, trong trần", () => {
  const want = { mimeType: "video/webm", userId: "bot-1", maxBytes: AGENT_VIDEO_MAX_BYTES };
  assert.equal(headProblem({ contentType: "video/webm", contentLength: 40 * 1024 * 1024, uploader: "bot-1" }, want), null);
  assert.match(headProblem({ contentType: "video/webm", contentLength: 10, uploader: "bot-2" }, want) ?? "", /người tải/);
  assert.match(headProblem({ contentType: "video/mp4", contentLength: 10, uploader: "bot-1" }, want) ?? "", /loại/);
  assert.match(headProblem({ contentType: "video/webm", contentLength: 0, uploader: "bot-1" }, want) ?? "", /rỗng/);
  assert.match(headProblem({ contentType: "video/webm", contentLength: AGENT_VIDEO_MAX_BYTES + 1, uploader: "bot-1" }, want) ?? "", /quá/);
  assert.match(headProblem({ contentType: "video/webm", contentLength: undefined, uploader: undefined }, want) ?? "", /người tải/);
});
