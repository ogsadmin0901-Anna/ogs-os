import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clientProjectBodyOf,
  emptyProjectStudioDraft,
  firstProjectStudioError,
  isProjectStudioDirty,
  projectStudioEmailLinkError,
  projectStudioErrors,
  projectStudioGateOk,
  projectStudioGateReason,
  studioFieldOfApi,
  type ProjectStudioDraft,
  type ProjectStudioQuote,
} from "./project-studio-model";
import { parseClientProjectBody } from "./project-issue-model";

// OGS-368 — luật thuần của form Tạo dự án (Create Studio, #project): ô bắt buộc, khung #gate (báo giá CEO đã duyệt + email), dự án nội bộ,
// lỗi máy chủ về đúng ô, thân yêu cầu khớp API POST /api/v1/projects.

const QUOTE: ProjectStudioQuote = { id: "q2", version: 2, recordedEmail: false, issuedProject: null };
const filled = (over: Partial<ProjectStudioDraft> = {}): ProjectStudioDraft => ({
  ...emptyProjectStudioDraft({ ownerId: "u1" }),
  customerId: "c1",
  brandId: "b1",
  name: "  Vận hành   2027 ",
  serviceId: "s1",
  startDate: "2027-01-04",
  endDate: "2027-03-31",
  quoteId: "q2",
  consent: "paste",
  emailLink: "https://mail.example.test/t/1",
  ...over,
});

test("Mở form: PIC mặc định người tạo, khách theo ngữ cảnh Client Studio; đổi ô → còn dữ liệu chưa lưu", () => {
  const d = emptyProjectStudioDraft({ ownerId: "me", customerId: "c9" });
  assert.equal(d.ownerId, "me");
  assert.equal(d.customerId, "c9");
  assert.equal(d.consent, "none");
  assert.equal(d.internal, false);
  assert.equal(isProjectStudioDirty(d, d), false);
  assert.equal(isProjectStudioDirty({ ...d, name: "x" }, d), true);
});

test("Ô bắt buộc: Khách, Nhãn, Tên, Dịch vụ, PIC, Ngày bắt đầu, Ngày kết thúc — lỗi theo thứ tự ô", () => {
  const errors = projectStudioErrors(emptyProjectStudioDraft({ ownerId: "" }));
  assert.deepEqual(errors, {
    customerId: "chonKhach",
    brandId: "chonNhan",
    name: "nhapTen",
    serviceId: "chonDichVu",
    ownerId: "chonPic",
    startDate: "chonNgayBatDau",
    endDate: "chonNgayKetThuc",
  });
  assert.equal(firstProjectStudioError(errors), "customerId");
  assert.deepEqual(projectStudioErrors(filled()), {});
  assert.deepEqual(projectStudioErrors(filled({ endDate: "2027-01-01" })), { endDate: "ketThucTruocBatDau" });
  assert.deepEqual(projectStudioErrors(filled({ name: "a".repeat(161) })), { name: "tenDai" });
  assert.deepEqual(projectStudioErrors(filled({ emailLink: "mail.google.com/x" })), { emailLink: "linkEmailSai" });
  assert.deepEqual(projectStudioErrors(filled({ workingLink: "drive" })), { workingLink: "workingLinkSai" });
  assert.equal(firstProjectStudioError({ note: "ghiChuDai" }), "note");
});

test("AC8: dự án nội bộ — không cần Khách / Nhãn, không có khối điều kiện (khung #gate luôn qua)", () => {
  const d = { ...emptyProjectStudioDraft({ ownerId: "u1", internal: true }), name: "Nội bộ", serviceId: "s1", startDate: "2027-01-01", endDate: "2027-01-31" };
  assert.deepEqual(projectStudioErrors(d), {});
  assert.equal(projectStudioGateOk(d, null), true);
});

test("AC2: khung #gate — chưa đủ báo giá CEO đã duyệt + email khách đồng ý thì nút Tạo khoá", () => {
  assert.equal(projectStudioGateOk(filled(), QUOTE), true, "dán link http(s)");
  assert.equal(projectStudioGateOk(filled({ consent: "none" }), QUOTE), false, "chưa có xác nhận email");
  assert.equal(projectStudioGateOk(filled({ emailLink: "" }), QUOTE), false, "chọn dán link nhưng chưa dán");
  assert.equal(projectStudioGateOk(filled({ emailLink: "javascript:alert(1)" }), QUOTE), false);
  assert.equal(projectStudioGateOk(filled({ quoteId: "" }), QUOTE), false, "chưa chọn báo giá");
  assert.equal(projectStudioGateOk(filled(), null), false, "Nhãn chưa có báo giá CEO đã duyệt");
  assert.equal(projectStudioGateOk(filled({ quoteId: "q1" }), QUOTE), false, "báo giá khác bản đang dùng");
  assert.equal(projectStudioGateOk(filled({ consent: "recorded" }), QUOTE), false, "xác nhận chưa có link email");
  assert.equal(projectStudioGateOk(filled({ consent: "recorded" }), { ...QUOTE, recordedEmail: true }), true, "xác nhận đã ghi link email");
});

test("Thân yêu cầu = API POST /api/v1/projects; «xác nhận đã ghi» không gửi link (máy chủ dùng link đã ghi)", () => {
  const body = clientProjectBodyOf(filled({ workingLink: " https://drive.example.test/a ", note: " ghi chú " }), QUOTE);
  assert.deepEqual(body, {
    client_id: "c1",
    brand_id: "b1",
    name: "Vận hành 2027",
    service_category_id: "s1",
    owner_id: "u1",
    start_date: "2027-01-04",
    end_date: "2027-03-31",
    quote_id: "q2",
    quote_version: 2,
    email_url: "https://mail.example.test/t/1",
    working_link: "https://drive.example.test/a",
    note: "ghi chú",
  });
  const parsed = parseClientProjectBody(body);
  assert.ok("value" in parsed, "máy chủ nhận đúng thân yêu cầu của form");
  const recorded = clientProjectBodyOf(filled({ consent: "recorded" }), { ...QUOTE, recordedEmail: true });
  assert.equal(recorded.email_url, null);
  const r = parseClientProjectBody(recorded);
  assert.ok("value" in r && r.value.emailUrl === null);
});

test("Lỗi máy chủ hiện dưới đúng ô của form", () => {
  assert.equal(studioFieldOfApi("client_id"), "customerId");
  assert.equal(studioFieldOfApi("brand_id"), "brandId");
  assert.equal(studioFieldOfApi("service_category_id"), "serviceId");
  assert.equal(studioFieldOfApi("owner_id"), "ownerId");
  assert.equal(studioFieldOfApi("start_date"), "startDate");
  assert.equal(studioFieldOfApi("end_date"), "endDate");
  assert.equal(studioFieldOfApi("quote_id"), "quoteId");
  assert.equal(studioFieldOfApi("email_url"), "emailLink");
  assert.equal(studioFieldOfApi("working_link"), "workingLink");
  assert.equal(studioFieldOfApi(null), null);
});

test("Khung #gate nói đúng chỗ còn thiếu (chưa nhãn / chưa báo giá / chưa email / link trống / link sai)", () => {
  assert.equal(projectStudioGateReason(filled({ brandId: "" }), null), "chuaChonNhan");
  assert.equal(projectStudioGateReason(filled(), null), "nhanChuaCoBaoGia");
  assert.equal(projectStudioGateReason(filled(), null, false), "chuaChonBaoGia", "đang nạp báo giá");
  assert.equal(projectStudioGateReason(filled({ quoteId: "" }), QUOTE), "chuaChonBaoGia");
  assert.equal(projectStudioGateReason(filled({ consent: "none" }), QUOTE), "chuaCoEmail");
  assert.equal(projectStudioGateReason(filled({ consent: "recorded" }), QUOTE), "xacNhanChuaCoLink");
  assert.equal(projectStudioGateReason(filled({ emailLink: "  " }), QUOTE), "chuaDanLink");
  assert.equal(projectStudioGateReason(filled({ emailLink: "mail.google.com/abc" }), QUOTE), "linkSai");
  assert.equal(projectStudioGateReason(filled(), QUOTE), null);
  assert.equal(projectStudioGateReason({ ...filled(), internal: true, brandId: "" }, null), null, "nội bộ");
});

test("Ô Link email: dán thiếu https:// → báo lỗi dưới ô (kiểm khi rời ô / đang gõ, không cần bấm Tạo)", () => {
  assert.equal(projectStudioEmailLinkError(filled({ emailLink: "mail.google.com/abc" })), "linkEmailSai");
  assert.equal(projectStudioEmailLinkError(filled({ emailLink: "javascript:alert(1)" })), "linkEmailSai");
  assert.equal(projectStudioEmailLinkError(filled()), null);
  assert.equal(projectStudioEmailLinkError(filled({ emailLink: "" })), null, "trống: khung #gate nhắc, không báo lỗi ô");
  assert.equal(projectStudioEmailLinkError(filled({ consent: "recorded", emailLink: "abc" })), null, "không ở chế độ dán link");
});
