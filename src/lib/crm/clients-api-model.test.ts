import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BRAND_CHANNELS,
  CLIENT_API_MSG,
  CUSTOMER_NOT_FOUND_MSG,
  brandCreateInput,
  brandDto,
  clientApiErrorStatus,
  clientCreateInput,
  clientDto,
  clientPatchInput,
  contactCreateInput,
  parseClientListQuery,
  type ClientDtoSource,
} from "@/lib/crm/clients-api-model";
import { CLIENT_STATUS_MSG } from "@/lib/crm/client-status-model";
import { activeBlockedMessage } from "@/lib/crm/customer-info-model";
import { duplicateNameMessage } from "@/lib/crm/customer-name";
import { TASK_AREA_MSG } from "@/lib/tasks/task-area-model";
import { WORK_VIEW_MSG } from "@/lib/tasks/work-view-model";

test("POST /clients: snake_case → đầu vào createCustomer; null bỏ qua khi tạo; trường lạ → 400", () => {
  assert.deepEqual(
    clientCreateInput({ name: "Nexhub", pic_id: "u1", legal_name: "Cty A", tax_id: "0101", address: "HN", payment_term: 30, team_id: null, space_id: "s1" }),
    { input: { name: "Nexhub", ownerId: "u1", invoiceName: "Cty A", taxCode: "0101", billingAddress: "HN", paymentTerm: 30, spaceId: "s1" } },
  );
  assert.deepEqual(clientCreateInput({ code: "CUS999" }), { status: 400, error: "Trường không hỗ trợ: code" });
  assert.deepEqual(clientCreateInput({ name: 12 }), { status: 422, error: "Giá trị của trường name không hợp lệ" });
  assert.deepEqual(clientCreateInput({ name: "A", payment_term: "30" }), { status: 422, error: "Giá trị của trường payment_term không hợp lệ" });
});

test("PATCH /clients/:id: status ngoài 5 giá trị → 422; null = xoá; không nhận space_id", () => {
  assert.deepEqual(clientPatchInput({ status: "CANCELLED", cancel_reason: "Hết ngân sách" }), { input: { status: "CANCELLED", cancelReason: "Hết ngân sách" } });
  assert.deepEqual(clientPatchInput({ status: "SIGN_OFF" }), { status: 422, error: CLIENT_STATUS_MSG.statusInvalid });
  assert.deepEqual(clientPatchInput({ status: null }), { status: 422, error: CLIENT_STATUS_MSG.statusInvalid });
  assert.deepEqual(clientPatchInput({ billing_email: null, team_id: null }), { input: { billingEmail: null, teamId: null } });
  assert.deepEqual(clientPatchInput({ space_id: "s2" }), { status: 400, error: "Trường không hỗ trợ: space_id" });
});

test("POST contacts: type bắt buộc (COMMERCIAL / FINANCE), role = chức danh", () => {
  assert.deepEqual(contactCreateInput({ name: "Lan" }), { status: 422, error: CLIENT_API_MSG.contactTypeRequired });
  assert.deepEqual(contactCreateInput({ name: "Lan", type: "SALES" }), { status: 422, error: CLIENT_API_MSG.contactTypeRequired });
  assert.deepEqual(contactCreateInput({ name: "Lan", type: "FINANCE", role: "Kế toán trưởng", email: "lan@a.vn", is_primary: true }), {
    input: { fullName: "Lan", title: "Kế toán trưởng", phone: null, email: "lan@a.vn", type: "FINANCE", isPrimary: true, isActive: true },
  });
  assert.deepEqual(contactCreateInput({ name: "Lan", type: "COMMERCIAL", channel: "ZALO" }), { status: 400, error: "Trường không hỗ trợ: channel" });
});

test("POST brands: kênh trong 7 giá trị (lạ → 422), gộp kênh trùng, link logo http(s)", () => {
  assert.deepEqual([...BRAND_CHANNELS], ["SHOPEE", "TIKTOK_SHOP", "LAZADA", "FACEBOOK", "WEBSITE", "ZALO", "OTHERS"]);
  assert.deepEqual(brandCreateInput({ name: "Cocoon", industry_id: "i1", channels: ["ZALO", "SHOPEE", "ZALO"] }), {
    input: { name: "Cocoon", industryId: "i1", channels: ["SHOPEE", "ZALO"], picId: null, logoUrl: null },
  });
  assert.deepEqual(brandCreateInput({ name: "A", channels: ["TIKI"] }), { status: 422, error: CLIENT_API_MSG.channelsInvalid });
  assert.deepEqual(brandCreateInput({ name: "A", channels: "SHOPEE" }), { status: 422, error: CLIENT_API_MSG.channelsInvalid });
  assert.deepEqual(brandCreateInput({ name: "A", logo_url: "logo.png" }), { status: 422, error: CLIENT_API_MSG.logoUrlInvalid });
  assert.equal((brandCreateInput({ name: "A", logo_url: " https://cdn.x/l.png " }) as { input: { logoUrl: string } }).input.logoUrl, "https://cdn.x/l.png");
  assert.deepEqual(brandCreateInput({ name: "A", archived: true }), { status: 400, error: "Trường không hỗ trợ: archived" });
});

test("GET /clients: tham số lọc", () => {
  const ok = parseClientListQuery(new URLSearchParams("status=PAUSED&q= nex &limit=9999"));
  assert.deepEqual(ok, { input: { spaceId: null, status: "PAUSED", q: "nex", limit: 500, offset: 0 } });
  assert.deepEqual(parseClientListQuery(new URLSearchParams("status=Pending")), { status: 422, error: CLIENT_STATUS_MSG.statusInvalid });
  assert.deepEqual(parseClientListQuery(new URLSearchParams("limit=-1")), { status: 422, error: CLIENT_API_MSG.queryInvalid });
});

const CLIENT: ClientDtoSource = {
  id: "c1",
  code: "CUS012",
  name: "Nexhub",
  status: "PITCHING",
  cancelReason: null,
  spaceId: "s1",
  ownerId: "u1",
  owner: { id: "u1", name: "An" },
  industryId: null,
  industry: null,
  teamId: "t1",
  team: { id: "t1", name: "Team A" },
  legalEntity: "Cty Nexhub",
  billingEmail: "kt@nexhub.vn",
  paymentTerm: 30,
  invoiceName: "CONG TY NEXHUB",
  taxCode: "0101",
  billingAddress: "Hà Nội",
  createdAt: new Date("2026-12-19T01:00:00Z"),
  updatedAt: new Date("2026-12-19T02:00:00Z"),
};

test("AC6: không có quyền xem hoá đơn → không có khoá tax_id / address / legal_name", () => {
  const hidden = clientDto(CLIENT, false);
  for (const key of ["tax_id", "address", "legal_name"]) assert.equal(key in hidden, false, key);
  assert.equal(hidden.billing_email, "kt@nexhub.vn");
  assert.equal(hidden.code, "CUS012");
  assert.equal(hidden.status, "PITCHING");
  const shown = clientDto(CLIENT, true);
  assert.equal(shown.tax_id, "0101");
  assert.equal(shown.address, "Hà Nội");
  assert.equal(shown.legal_name, "CONG TY NEXHUB");
  assert.equal(shown.pic_id, "u1");
});

test("brandDto: snake_case, archived theo archivedAt", () => {
  const dto = brandDto({
    id: "b1",
    customerId: "c1",
    name: "Cocoon",
    industryId: "i1",
    industry: { id: "i1", name: "Beauty" },
    channels: ["SHOPEE"],
    picId: null,
    pic: null,
    logoUrl: null,
    archivedAt: null,
    createdAt: new Date("2026-12-19T00:00:00Z"),
  });
  assert.deepEqual(dto, {
    id: "b1",
    client_id: "c1",
    name: "Cocoon",
    industry_id: "i1",
    industry: { id: "i1", name: "Beauty" },
    channels: ["SHOPEE"],
    pic_id: null,
    pic: null,
    logo_url: null,
    archived: false,
    created_at: "2026-12-19T00:00:00.000Z",
  });
});

test("mã HTTP theo câu lỗi: 403 quyền, 404 không thấy, 409 trùng, 422 dữ liệu sai", () => {
  assert.equal(clientApiErrorStatus(CLIENT_STATUS_MSG.createDenied), 403);
  assert.equal(clientApiErrorStatus(CLIENT_STATUS_MSG.readOnly), 403);
  assert.equal(clientApiErrorStatus(WORK_VIEW_MSG.customerTeamDenied), 403);
  assert.equal(clientApiErrorStatus("Bạn không có quyền sửa khách hàng trong space này"), 403);
  assert.equal(clientApiErrorStatus("Bạn không có quyền tạo khách hàng trong space này"), 403);
  assert.equal(clientApiErrorStatus("Đổi người phụ trách khách hàng cần quyền “Sửa khách hàng của người khác”"), 403);
  assert.equal(clientApiErrorStatus(CUSTOMER_NOT_FOUND_MSG), 404);
  assert.equal(clientApiErrorStatus(TASK_AREA_MSG.brandNotFound), 404);
  assert.equal(clientApiErrorStatus(TASK_AREA_MSG.brandDuplicate), 409);
  assert.equal(clientApiErrorStatus(duplicateNameMessage({ code: "CUS001", name: "Nexhub" })), 409);
  assert.equal(clientApiErrorStatus(CLIENT_STATUS_MSG.cancelReasonRequired), 422);
  assert.equal(clientApiErrorStatus(CLIENT_STATUS_MSG.statusInvalid), 422);
  assert.equal(clientApiErrorStatus(activeBlockedMessage(["Pháp nhân ký HĐ", "Đầu mối chính"])), 422);
  assert.equal(clientApiErrorStatus(WORK_VIEW_MSG.customerTeamNotFound), 422, "team_id không tồn tại");
  assert.equal(clientApiErrorStatus(CLIENT_API_MSG.industryNotFound), 422);
  assert.equal(clientApiErrorStatus(CLIENT_API_MSG.picNotFound), 422);
  assert.equal(clientApiErrorStatus("Người được chọn không phải thành viên của space này"), 422, "pic_id không thuộc space");
  assert.equal(clientApiErrorStatus("Unauthorized"), 401);
});
