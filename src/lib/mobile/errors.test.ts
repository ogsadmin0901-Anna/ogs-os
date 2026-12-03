import { test } from "node:test";
import assert from "node:assert/strict";
import { MOBILE_ERROR, mobileErrorStatus } from "./errors";

test("không phải thành viên → 403 câu tiếng Việt", () => {
  assert.deepEqual(mobileErrorStatus("Forbidden"), { status: 403, text: MOBILE_ERROR.FORBIDDEN });
});

test("hết phiên / bị khoá → 401 (app quay về đăng nhập)", () => {
  assert.equal(mobileErrorStatus("Unauthorized").status, 401);
  assert.equal(mobileErrorStatus("Account is locked").status, 401);
});

test("không tìm thấy → 404; lỗi nghiệp vụ khác → 400 giữ nguyên câu", () => {
  assert.equal(mobileErrorStatus("Channel not found").status, 404);
  assert.equal(mobileErrorStatus("Message not found").status, 404);
  assert.deepEqual(mobileErrorStatus("Tin nhắn không được để trống"), { status: 400, text: "Tin nhắn không được để trống" });
});

test("sửa / xoá tin của người khác → 403 câu tiếng Việt", () => {
  assert.deepEqual(mobileErrorStatus("Only the author can edit this message"), { status: 403, text: MOBILE_ERROR.NOT_AUTHOR_EDIT });
  assert.deepEqual(mobileErrorStatus("Chỉ người gửi hoặc người quản lý Chat mới xoá được tin nhắn này"), {
    status: 403,
    text: MOBILE_ERROR.NOT_AUTHOR_DELETE,
  });
});

test("lỗi work item / bình luận → 404 / 403 riêng, không lẫn câu chat", () => {
  assert.equal(mobileErrorStatus("Mục này không tồn tại hoặc đã bị xoá").status, 404);
  assert.equal(mobileErrorStatus("Đối tượng của bình luận không tồn tại hoặc bạn không có quyền xem").status, 404);
  assert.deepEqual(mobileErrorStatus("Bạn không có quyền sửa mục này"), { status: 403, text: "Bạn không có quyền sửa mục này" });
  assert.equal(mobileErrorStatus("Forbidden").text, MOBILE_ERROR.FORBIDDEN);
});

test("câu chỉ-xem của Lịch (TASK_READ_ONLY) → 403 giữ nguyên câu; không tìm thấy việc → 404", () => {
  const readOnly = "Bạn chỉ có quyền xem — việc của người khác cần quyền “Sửa việc của người khác” của space";
  assert.deepEqual(mobileErrorStatus(readOnly), { status: 403, text: readOnly });
  assert.equal(mobileErrorStatus("Không tìm thấy công việc này (hoặc bạn không có quyền xem)").status, 404);
});

test("lỗi khách hàng → 404 / 403 riêng", () => {
  assert.equal(mobileErrorStatus("Khách hàng không tồn tại hoặc đã bị xoá").status, 404);
  const denied = [
    "Bạn không có quyền sửa khách hàng trong space này",
    "Bạn chỉ sửa được khách hàng mình phụ trách — khách của người khác cần quyền “Sửa khách hàng của người khác”",
    "Đổi người phụ trách khách hàng cần quyền “Sửa khách hàng của người khác”",
    'Bạn chưa được cấp quyền "Bình luận" trong space này',
  ];
  for (const text of denied) assert.deepEqual(mobileErrorStatus(text), { status: 403, text });
  assert.equal(mobileErrorStatus("Tên khách hàng không được để trống").status, 400);
});

test("duyệt code / bước người: không đúng người → 403; việc đã sang bước khác → 409 bỏ “tải lại trang”", () => {
  const notApprover = "Chỉ người phụ trách / PIC dự án (hoặc người tạo việc / admin) duyệt code";
  assert.deepEqual(mobileErrorStatus(notApprover), { status: 403, text: notApprover });
  assert.deepEqual(mobileErrorStatus("Chỉ Bình (hoặc admin) bấm được"), { status: 403, text: "Chỉ Bình (hoặc admin) bấm được" });
  assert.deepEqual(mobileErrorStatus("Việc không còn chờ duyệt code — tải lại trang"), { status: 409, text: "Việc không còn chờ duyệt code" });
  assert.equal(mobileErrorStatus("Việc không còn ở bước Xong — tải lại trang").status, 409);
  assert.equal(mobileErrorStatus("Việc không còn ở bước này — tải lại trang").status, 409);
  assert.deepEqual(mobileErrorStatus("Bước này không còn trong quy trình — tải lại trang"), {
    status: 409,
    text: "Bước này không còn trong quy trình",
  });
  // Câu "Chỉ …" khác không bị nhận nhầm.
  assert.equal(mobileErrorStatus("Chỉ được đổi trạng thái").status, 400);
});

test("câu “— tải lại trang” của chỗ khác giữ 400 nguyên câu", () => {
  assert.deepEqual(mobileErrorStatus("Team không tồn tại — tải lại trang"), { status: 400, text: "Team không tồn tại — tải lại trang" });
});
