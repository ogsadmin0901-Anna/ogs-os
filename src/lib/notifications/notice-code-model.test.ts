import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { findSpaceCodes, partsForRecipient, rewriteSpaceCodes } from "./notice-code-model";
import { userTaskParts, type UserTaskParts } from "@/lib/work-item-task-code";
import { codeReviewNoticeTitle, humanStepNoticeTitle, needsHumanNoticeTitle } from "@/lib/waiting/waiting-model";
import { REVIEW_NOTICE } from "@/lib/task-review-model";
import { APPROVAL_NOTICE } from "@/lib/task-approval-model";
import { commentSubject } from "@/lib/comment-notify-model";
import { buildTaskMessage } from "@/lib/agent/message-format";

// OGS-331 — mỗi việc chỉ hiện 1 mã TASK-#### ở chỗ người dùng thấy; khoá KEY-số (OGS-310, CRM-12…) chỉ cho bot / API / MCP / nhánh git.

/** Có khoá dạng KEY-số (không phải TASK-####) trong chữ người dùng đọc không. */
const hasSpaceKey = (text: string) => findSpaceCodes(text).length > 0;

const item: UserTaskParts = userTaskParts({ taskCode: "TASK-0360", title: "Việc của tôi: Daily Focus" });
const sub: UserTaskParts = userTaskParts({ taskCode: "TASK-0360", title: "Việc cha" }, { title: "Tick Done" });
const bare: UserTaskParts = userTaskParts({ taskCode: null, title: "Việc chưa cấp số" });

test("findSpaceCodes: nhận KEY-số, bỏ TASK-####, bỏ mã trong link / đường dẫn", () => {
  assert.deepEqual(
    findSpaceCodes("Chờ bạn duyệt code: OGS-310 và CRM-0012, TASK-0360").map((h) => h.code),
    ["OGS-310", "CRM-12"],
  );
  assert.deepEqual(findSpaceCodes("Xem https://os.ogs.vn/chat/item/OGS-310 hoặc /chat/item/OGS-311 (/x/OGS-312)"), []);
  assert.deepEqual(findSpaceCodes("nhánh ai/OGS-310"), [], "đường dẫn kiểu ai/OGS-310 dính chữ trước → không phải mã đứng riêng");
  assert.deepEqual(findSpaceCodes("ogs-310 OGS-0 aOGS-1 OGS-1a"), [], "chữ thường, số 0, dính chữ → không nhận");
});

test("rewriteSpaceCodes (AC1): đổi đúng mã đã tìm ra, giữ link, mã lạ để nguyên", () => {
  const found = new Map([["OGS-310", item]]);
  assert.equal(
    rewriteSpaceCodes("Chờ bạn duyệt code: OGS-310 Việc của tôi: Daily Focus", found),
    "Chờ bạn duyệt code: TASK-0360 Việc của tôi: Daily Focus",
  );
  assert.equal(rewriteSpaceCodes("OGS-310 xong. Link: https://os.ogs.vn/chat/item/OGS-310", found), "TASK-0360 xong. Link: https://os.ogs.vn/chat/item/OGS-310");
  assert.equal(rewriteSpaceCodes("Không rõ OGS-999", found), "Không rõ OGS-999", "không tìm ra việc → không đổi");
  assert.equal(rewriteSpaceCodes("Không có mã", found), "Không có mã");
});

test("rewriteSpaceCodes (AC4): việc con → TASK cha › tên; không có mã TASK → tên (không mã rỗng, không 'Việc' trống)", () => {
  const found = new Map([["OGS-314", sub], ["OGS-400", bare]]);
  assert.equal(rewriteSpaceCodes("Cần người xử lý: OGS-314 Tick Done", found), "Cần người xử lý: TASK-0360 › Tick Done");
  assert.equal(rewriteSpaceCodes("OGS-314 chờ bạn", found), "TASK-0360 › Tick Done chờ bạn");
  assert.equal(rewriteSpaceCodes("Chờ bạn duyệt code: OGS-400 Việc chưa cấp số", found), "Chờ bạn duyệt code: Việc chưa cấp số");
  assert.equal(rewriteSpaceCodes("Đến hạn: OGS-400", found), "Đến hạn: Việc chưa cấp số");
  for (const text of ["Cần người xử lý: OGS-314 Tick Done", "Đến hạn: OGS-400"]) assert.equal(hasSpaceKey(rewriteSpaceCodes(text, found)), false);
});

test("partsForRecipient: người nhận không xem được việc (HR & FIN, Riêng tư) → không lộ tên việc", () => {
  assert.deepEqual(partsForRecipient(sub, true), sub, "xem được → đủ mã cha › tên việc con");
  const hiddenSub = partsForRecipient(sub, false);
  assert.ok(hiddenSub);
  assert.equal(rewriteSpaceCodes("Bình luận nhắc HRF-12 cần xem", new Map([["HRF-12", hiddenSub]])), "Bình luận nhắc TASK-0360 cần xem");
  assert.equal(partsForRecipient(bare, false), null, "không có mã TASK → để nguyên (không chèn tên)");
  const hiddenItem = partsForRecipient(item, false);
  assert.ok(hiddenItem);
  assert.equal(rewriteSpaceCodes("HRF-310 xong", new Map([["HRF-310", hiddenItem]])), "TASK-0360 xong");
  for (const p of [hiddenSub, hiddenItem]) assert.equal(p.name, "");
});

test("Mẫu tiêu đề thông báo (AC1, AC2, AC4): chỉ TASK-####, không khoá KEY-số", () => {
  const titles = [
    codeReviewNoticeTitle(item),
    codeReviewNoticeTitle(sub),
    codeReviewNoticeTitle(bare),
    humanStepNoticeTitle(item, "Người test tay"),
    humanStepNoticeTitle(sub, "Người test tay"),
    humanStepNoticeTitle(bare, "Người test tay"),
    needsHumanNoticeTitle(item),
    needsHumanNoticeTitle(sub),
    needsHumanNoticeTitle(bare),
    REVIEW_NOTICE.requestTitle("TASK-0360", "Báo giá"),
    REVIEW_NOTICE.approvedTitle("", "Báo giá"),
    REVIEW_NOTICE.changesTitle("TASK-0360", "Báo giá"),
    APPROVAL_NOTICE.ceoTitle("", "Báo giá"),
    commentSubject("TASK-0360", "Báo giá"),
    commentSubject("TASK-0360 ›", "Việc con"),
    buildTaskMessage("Hỏi", { code: "TASK-0360", sub: true, title: "Việc con", url: "/spaces/s/work-items/w" }),
  ];
  for (const title of titles) {
    assert.equal(hasSpaceKey(title), false, title);
    assert.doesNotMatch(title, /:\s{2,}|^\s|Việc\s*$/, `không mã rỗng / "Việc" trống: ${title}`);
  }
  assert.equal(codeReviewNoticeTitle(item), "Chờ bạn duyệt code: TASK-0360 Việc của tôi: Daily Focus");
  assert.equal(REVIEW_NOTICE.approvedTitle("", "Báo giá"), "Đã duyệt: Báo giá");
});

// ---------- Bài rà mã nguồn (AC2) ----------

const ROOT = join(__dirname, "..", "..");
const NOTIFY_CALL = /\b(createNotifications?|createOrMergeNotification|prepareNotification)\(/;
/** Ghép khoá KEY-số: `${x.space.key}-${x.taskNumber}`, `${key}-${n}`, legacyCode(…), taskCodeOf(…) (khoá cho bot). */
const KEY_BUILD = /key\}-\$\{|legacyCode\(|taskCodeOf\(/;
/**
 * File gửi thông báo mà vẫn ghép khoá KEY-số cho chỗ KHÔNG phải chữ người đọc (lý do kèm theo). Thêm vào đây phải có lý do thật.
 */
const NOTIFY_ALLOW: Record<string, string> = {
  "lib/notify.ts": "tra việc theo khoá KEY-số để ĐỔI sang TASK (chặn chung)",
  "lib/agent/release.ts": "mã trả cho bước phát hành (API deploy), tiêu đề thông báo dùng taskCode",
};

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

const files = walk(ROOT).map((path) => ({ rel: relative(ROOT, path).split("\\").join("/"), text: readFileSync(path, "utf8") }));

test("Bài rà: mọi nơi gửi thông báo không ghép khoá KEY-số vào chữ người đọc", () => {
  const senders = files.filter((f) => NOTIFY_CALL.test(f.text) && f.rel !== "lib/notifications/notice-code-model.ts");
  assert.ok(senders.length >= 10, `tìm thấy ${senders.length} file gửi thông báo`);
  const bad = senders.filter((f) => !NOTIFY_ALLOW[f.rel] && KEY_BUILD.test(f.text)).map((f) => f.rel);
  assert.deepEqual(bad, []);
});

/**
 * Ghép khoá KEY-số cho màn hình: JSX `{key}-{taskNumber}`, chuỗi mẫu `${spaceKey}-${row.taskNumber}`, nối chuỗi `spaceKey + "-" +
 * s.taskNumber` (review OGS-331 — ô chọn việc ở Bản phát hành).
 */
const UI_KEY_BUILD =
  /\{\w*[kK]ey\}-\{\w*\.?[tT]askNumber\}|[kK]ey\}-\$\{[\w.?]*[tT]askNumber\}|[kK]ey\s*\+\s*["'`]-["'`]\s*\+\s*[\w.?]*[tT]askNumber/;

test("UI_KEY_BUILD bắt đủ các kiểu ghép", () => {
  for (const code of ["{spaceKey}-{item.taskNumber}", "`${spaceKey}-${row.taskNumber}`", 'spaceKey + "-" + s.taskNumber', "key + '-' + taskNumber"]) {
    assert.match(code, UI_KEY_BUILD, code);
  }
  assert.doesNotMatch("s.taskCode ? `${s.taskCode} ${s.title}` : s.title", UI_KEY_BUILD);
});

/** File nạp dữ liệu cho màn vận hành agent — cố ý giữ khoá KEY-số (màn của bot, xem ghi chú OGS-331). */
const QUERIES_ALLOW: Record<string, string> = {
  "lib/data-hub/agent-control-queries.ts": "màn điều khiển agent (vận hành bot)",
};

test("Bài rà: file nạp dữ liệu cho màn hình (lib/**/*queries*.ts) không ghép khoá KEY-số", () => {
  const queries = files.filter((f) => f.rel.startsWith("lib/") && /queries[^/]*\.ts$/.test(f.rel) && !QUERIES_ALLOW[f.rel]);
  assert.ok(queries.length >= 5, `tìm thấy ${queries.length} file queries`);
  assert.deepEqual(queries.filter((f) => UI_KEY_BUILD.test(f.text) || /legacyCode\(/.test(f.text)).map((f) => f.rel), []);
});

test("Bài rà: màn hình (components / app) không ghép khoá KEY-số, không còn dòng 'Mã cũ'", () => {
  const ui = files.filter((f) => f.rel.startsWith("components/") || f.rel.startsWith("app/(dashboard)/"));
  assert.deepEqual(ui.filter((f) => UI_KEY_BUILD.test(f.text)).map((f) => f.rel), []);
  assert.deepEqual(ui.filter((f) => /LEGACY_CODE_LABEL|legacyCodeTitle|hit\.oldCode/.test(f.text)).map((f) => f.rel), []);
});
