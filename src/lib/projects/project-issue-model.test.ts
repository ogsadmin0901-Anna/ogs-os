import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PROJECT_ISSUE_MSG,
  PROJECT_PREPARING_STATUS,
  alreadyIssuedMessage,
  cleanEmailUrl,
  httpUrlOf,
  issuedBeforeMessage,
  cleanQuoteVersion,
  isQuoteCeoApproved,
  parseClientProjectBody,
  quoteIssueDecision,
  rightQuoteVersion,
} from "./project-issue-model";
import { PROJECT_CONTRACT_STATUSES, projectContractStatusCode } from "./client-project-model";

// OGS-368 — luật thuần cấp PRJ theo báo giá CEO đã duyệt + link email khách đồng ý. Phần khoá DB (bấm 2 lần / song song → 1 PRJ) chạy ở
// project-issue-store.db.test.ts.

const at = new Date("2026-12-20T03:00:00Z");
const BODY = {
  client_id: "c1",
  brand_id: "b1",
  name: "  Dự án   Tết 2027 ",
  service_category_id: "s1",
  owner_id: "u1",
  start_date: "2027-01-04",
  end_date: "2027-03-31",
  quote_id: "q2",
  quote_version: 2,
  email_url: "https://mail.example.test/thread/abc",
};

const Q = (version: number, status: string, approved = true) => ({ id: `q${version}`, version, status, ceoApprovedAt: approved ? at : null, brandId: "b1", clientId: "c1" });
const brandQuotes = [Q(1, "SUPERSEDED"), Q(2, "SENT"), Q(3, "PENDING_CEO", false)];

test("Status HĐ «Chuẩn bị» có trong danh mục Status HĐ của dự án (Q2)", () => {
  assert.equal(PROJECT_PREPARING_STATUS, "Chuẩn bị");
  assert.ok(PROJECT_CONTRACT_STATUSES.includes(PROJECT_PREPARING_STATUS));
  assert.equal(projectContractStatusCode(PROJECT_PREPARING_STATUS), "PREPARING");
});

test("Form Tạo Project: đủ ô → nhận (tên gọn khoảng trắng); thiếu ô → lỗi đúng ô, theo thứ tự ô trên form", () => {
  assert.deepEqual(parseClientProjectBody(BODY), {
    value: {
      clientId: "c1",
      brandId: "b1",
      name: "Dự án Tết 2027",
      serviceId: "s1",
      ownerId: "u1",
      startDate: "2027-01-04",
      endDate: "2027-03-31",
      quoteId: "q2",
      quoteVersion: 2,
      emailUrl: "https://mail.example.test/thread/abc",
      workingLink: null,
      note: "",
    },
  });
  const without = (k: keyof typeof BODY) => Object.fromEntries(Object.entries(BODY).filter(([key]) => key !== k));
  assert.deepEqual(parseClientProjectBody(without("client_id")), { error: PROJECT_ISSUE_MSG.clientRequired, field: "client_id" });
  assert.deepEqual(parseClientProjectBody(without("brand_id")), { error: PROJECT_ISSUE_MSG.brandRequired, field: "brand_id" });
  assert.deepEqual(parseClientProjectBody({ ...BODY, name: "  " }), { error: PROJECT_ISSUE_MSG.nameRequired, field: "name" });
  assert.deepEqual(parseClientProjectBody(without("service_category_id")), { error: PROJECT_ISSUE_MSG.serviceRequired, field: "service_category_id" });
  const noOwner = parseClientProjectBody(without("owner_id"));
  assert.ok("value" in noOwner && noOwner.value.ownerId === null, "v3: PIC bỏ trống = người tạo (máy chủ điền)");
  assert.deepEqual(parseClientProjectBody({ ...BODY, owner_id: "x y" }), { error: PROJECT_ISSUE_MSG.picNotFound, field: "owner_id" });
  assert.deepEqual(parseClientProjectBody({ ...BODY, end_date: "2027-01-01" }), { error: PROJECT_ISSUE_MSG.periodOrder, field: "end_date" });
  assert.deepEqual(parseClientProjectBody({ ...BODY, start_date: "2027-02-30" }), { error: PROJECT_ISSUE_MSG.dateInvalid, field: "start_date" });
  assert.deepEqual(parseClientProjectBody(without("quote_id")), { error: PROJECT_ISSUE_MSG.quoteRequired, field: "quote_id" });
  assert.deepEqual(parseClientProjectBody(without("quote_version")), { error: PROJECT_ISSUE_MSG.quoteVersionRequired, field: "quote_id" });
  // v3: ngày bắt đầu + ngày kết thúc bắt buộc.
  assert.deepEqual(parseClientProjectBody({ ...BODY, start_date: "" }), { error: "Chọn ngày bắt đầu", field: "start_date" });
  assert.deepEqual(parseClientProjectBody(without("end_date")), { error: "Chọn ngày kết thúc", field: "end_date" });
  // Khối gập: Working link (http/https), Ghi chú triển khai (≤ 5000 ký tự).
  const full = parseClientProjectBody({ ...BODY, working_link: " https://drive.example.test/x ", note: "  Bắt đầu tuần 2 " });
  assert.ok("value" in full && full.value.workingLink === "https://drive.example.test/x" && full.value.note === "Bắt đầu tuần 2");
  assert.deepEqual(parseClientProjectBody({ ...BODY, working_link: "drive/x" }), { error: PROJECT_ISSUE_MSG.workingLinkInvalid, field: "working_link" });
  assert.deepEqual(parseClientProjectBody({ ...BODY, note: "a".repeat(5001) }), { error: PROJECT_ISSUE_MSG.noteTooLong, field: "note" });
  assert.deepEqual(parseClientProjectBody({ ...BODY, annex_id: "a1" }), { error: PROJECT_ISSUE_MSG.bodyInvalid, field: null }, "không nhận phụ lục");
});

test("Ngoại lệ: thiếu link email → «Cần link email khách đồng ý báo giá»; link chỉ kiểm http(s), ai gửi cũng được", () => {
  // Bỏ trống link = dùng link đã ghi ở xác nhận báo giá; không có cả hai → chặn ở bước cấp (quoteIssueDecision).
  const without = Object.fromEntries(Object.entries(BODY).filter(([k]) => k !== "email_url"));
  const parsed = parseClientProjectBody(without);
  assert.ok("value" in parsed && parsed.value.emailUrl === null);
  assert.ok("value" in parseClientProjectBody({ ...BODY, email_url: "   " }));
  assert.deepEqual(parseClientProjectBody({ ...BODY, email_url: "mail/abc" }), { error: PROJECT_ISSUE_MSG.emailInvalid, field: "email_url" });
  const base = { quote: Q(2, "SENT"), brandId: "b1", requestedVersion: 2, brandQuotes, issuedProject: null };
  assert.deepEqual(quoteIssueDecision({ ...base, emailUrl: null, recordedEmailUrl: null }), {
    kind: "error",
    message: "Cần link email khách đồng ý báo giá",
    status: 422,
    field: "email_url",
  });
  assert.deepEqual(quoteIssueDecision({ ...base, emailUrl: null, recordedEmailUrl: "https://mail.example.test/1" }), { kind: "issue" }, "xác nhận đã ghi link");
  assert.deepEqual(quoteIssueDecision({ ...base, emailUrl: "https://mail.example.test/2", recordedEmailUrl: null }), { kind: "issue" }, "dán link");
  assert.equal(httpUrlOf(" https://a.test ", 100), "https://a.test");
  assert.equal(httpUrlOf("https://a.test/xxxxxxxx", 10), null);
  for (const bad of ["mail.google.com/abc", "javascript:alert(1)", "ftp://x.test/a", 12]) {
    assert.deepEqual(cleanEmailUrl(bad), { error: PROJECT_ISSUE_MSG.emailInvalid }, String(bad));
  }
  assert.deepEqual(cleanEmailUrl(" http://outlook.example.test/m/1 "), { value: "http://outlook.example.test/m/1" });
  assert.deepEqual(cleanEmailUrl(`https://x.test/${"a".repeat(2000)}`), { error: PROJECT_ISSUE_MSG.emailInvalid });
});

test("Phiên bản báo giá gửi lên: số nguyên ≥ 1 (chuỗi số cũng nhận)", () => {
  assert.equal(cleanQuoteVersion(3), 3);
  assert.equal(cleanQuoteVersion("4"), 4);
  for (const bad of [0, -1, 1.5, "v2", null, undefined]) assert.equal(cleanQuoteVersion(bad), null, String(bad));
});

test("Báo giá đã duyệt = CEO đã duyệt (CEO đã duyệt / Đã gửi khách / Khách xác nhận); phiên bản đúng = bản mới nhất còn dùng", () => {
  assert.equal(isQuoteCeoApproved({ status: "CEO_APPROVED", ceoApprovedAt: at }), true);
  assert.equal(isQuoteCeoApproved({ status: "SENT", ceoApprovedAt: at }), true);
  assert.equal(isQuoteCeoApproved({ status: "CONFIRMED", ceoApprovedAt: at }), true);
  assert.equal(isQuoteCeoApproved({ status: "PENDING_CEO", ceoApprovedAt: null }), false);
  assert.equal(isQuoteCeoApproved({ status: "SUPERSEDED", ceoApprovedAt: at }), false, "bản đã thay thế không dùng");
  const quotes = [
    { version: 1, status: "SUPERSEDED", ceoApprovedAt: at },
    { version: 2, status: "CEO_APPROVED", ceoApprovedAt: at },
    { version: 3, status: "PENDING_CEO", ceoApprovedAt: null },
  ];
  assert.equal(rightQuoteVersion(quotes), 2);
  assert.equal(rightQuoteVersion([{ version: 1, status: "DRAFT", ceoApprovedAt: null }]), null);
});

const decide = (quote: ReturnType<typeof Q> | null, requestedVersion: number, issuedProject: { code: string | null; name: string } | null = null) =>
  quoteIssueDecision({ quote, brandId: "b1", requestedVersion, brandQuotes, issuedProject });

test("AC1: báo giá CEO duyệt đúng phiên bản, chưa cấp → được cấp", () => {
  assert.deepEqual(decide(Q(2, "SENT"), 2), { kind: "issue" });
  assert.deepEqual(decide(Q(2, "CONFIRMED"), 2), { kind: "issue" }, "khách đã xác nhận trước (OGS-176) vẫn cấp được");
});

test("AC2: báo giá chưa CEO duyệt / sai phiên bản → chặn, báo phiên bản đúng", () => {
  assert.deepEqual(decide(Q(3, "PENDING_CEO", false), 3), {
    kind: "error",
    message: "Báo giá v3 chưa được CEO duyệt — chọn phiên bản CEO đã duyệt (đúng là v2)",
    status: 422,
    field: "quote_id",
  });
  // v3: bản Đã thay thế (khách xác nhận rồi mới có phiên bản mới) → chặn, báo chọn đúng phiên bản.
  assert.deepEqual(decide(Q(1, "SUPERSEDED"), 1), {
    kind: "error",
    message: "Báo giá v1 đã được thay bằng phiên bản mới — chọn đúng phiên bản v2",
    status: 422,
    field: "quote_id",
  });
  assert.deepEqual(
    quoteIssueDecision({ quote: Q(1, "SUPERSEDED"), brandId: "b1", requestedVersion: 1, brandQuotes: [Q(1, "SUPERSEDED"), Q(2, "PENDING_CEO", false)], issuedProject: null }),
    { kind: "error", message: PROJECT_ISSUE_MSG.quoteSupersededNone.replace("{version}", "1"), status: 422, field: "quote_id" },
  );
  assert.deepEqual(decide(Q(2, "SENT"), 3), { kind: "error", message: "Sai phiên bản báo giá — phiên bản CEO đã duyệt đúng là v2", status: 422, field: "quote_id" }, "form thấy bản khác");
  const none = quoteIssueDecision({ quote: Q(1, "DRAFT", false), brandId: "b1", requestedVersion: 1, brandQuotes: [Q(1, "DRAFT", false)], issuedProject: null });
  assert.deepEqual(none, { kind: "error", message: PROJECT_ISSUE_MSG.quoteNotApprovedNone.replace("{version}", "1"), status: 422, field: "quote_id" });
  assert.deepEqual(decide(null, 2), { kind: "error", message: PROJECT_ISSUE_MSG.quoteNotFound, status: 404, field: "quote_id" });
  assert.deepEqual(quoteIssueDecision({ quote: Q(2, "SENT"), brandId: "b9", requestedVersion: 2, brandQuotes, issuedProject: null }), {
    kind: "error",
    message: PROJECT_ISSUE_MSG.quoteOtherBrand,
    status: 422,
    field: "quote_id",
  });
});

test("AC3 (v3): xác nhận báo giá đã cấp PRJ → không tạo mới, trả về PRJ cũ kèm «Xác nhận này đã cấp PRJ…»", () => {
  assert.deepEqual(decide(Q(2, "CONFIRMED"), 2, { code: "PRJ042", name: "Dự án A" }), { kind: "issued", message: "Xác nhận này đã cấp PRJ042" });
  assert.deepEqual(decide(Q(1, "SUPERSEDED"), 1, { code: null, name: "Dự án B" }), { kind: "issued", message: "Xác nhận này đã cấp Dự án B" }, "PRJ đã cấp vẫn trả về dù sau đó có bản mới");
  assert.equal(issuedBeforeMessage("PRJ007"), "Xác nhận này đã cấp PRJ007");
  // Gia hạn vẫn báo 409 bằng câu cũ.
  assert.equal(alreadyIssuedMessage(5, "Dự án chưa mã"), "Xác nhận báo giá v5 đã cấp Dự án chưa mã — không tạo PRJ thứ 2");
});

test("AC6: không câu báo nào của luật mới đòi phụ lục đã ký", () => {
  for (const msg of Object.values(PROJECT_ISSUE_MSG)) assert.doesNotMatch(msg, /phụ lục|đã ký|hai bên ký/i, msg);
});
