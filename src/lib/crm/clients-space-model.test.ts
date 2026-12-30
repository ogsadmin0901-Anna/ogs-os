import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CLIENTS_SPACE_MSG, CLIENTS_SPACE_WHERE, customerCreateSpace, isClientsSpace } from "./clients-space-model";
import { CLIENTS_SPACE_KEY } from "@/lib/spaces/space-frame-model";
import { clientApiErrorStatus } from "./clients-api-model";
import { SERVER_ERROR_SOURCES } from "@/i18n/server-error-sources";

// OGS-383 — khách chỉ tạo trong space Clients.

const ROOT = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");
const CLIENTS = "clients-id";
const FINANCE = "finance-id";

test("isClientsSpace: đúng mã CRM (không phân biệt hoa thường) + loại CRM; Finance / thiếu mã / loại khác → không", () => {
  assert.equal(CLIENTS_SPACE_KEY, "CRM");
  assert.equal(isClientsSpace({ key: "CRM", type: "CRM" }), true);
  assert.equal(isClientsSpace({ key: " crm ", type: "CRM" }), true);
  assert.equal(isClientsSpace({ key: "FIN", type: "CRM" }), false);
  assert.equal(isClientsSpace({ key: "", type: "CRM" }), false);
  assert.equal(isClientsSpace({ key: null, type: "CRM" }), false);
  assert.equal(isClientsSpace({ key: "CRM", type: "SCRUM" }), false);
  assert.equal(isClientsSpace(null), false);
  assert.deepEqual(CLIENTS_SPACE_WHERE, { key: { equals: "CRM", mode: "insensitive" }, type: "CRM" });
});

test("customerCreateSpace: không gửi space → Clients (AC3)", () => {
  assert.deepEqual(customerCreateSpace(undefined, CLIENTS), { spaceId: CLIENTS });
  assert.deepEqual(customerCreateSpace(null, CLIENTS), { spaceId: CLIENTS });
  assert.deepEqual(customerCreateSpace("", CLIENTS), { spaceId: CLIENTS });
  assert.deepEqual(customerCreateSpace(CLIENTS, CLIENTS), { spaceId: CLIENTS });
});

test("customerCreateSpace: space Finance / space khác → từ chối, câu rõ (AC2)", () => {
  assert.deepEqual(customerCreateSpace(FINANCE, CLIENTS), { error: "Khách hàng chỉ được tạo trong không gian Clients" });
  assert.deepEqual(customerCreateSpace(123, CLIENTS), { error: CLIENTS_SPACE_MSG.wrongSpace });
});

test("customerCreateSpace: chưa có space Clients → 'Chưa có không gian Clients', không cho space khác", () => {
  assert.deepEqual(customerCreateSpace(undefined, null), { error: "Chưa có không gian Clients" });
  assert.deepEqual(customerCreateSpace(FINANCE, null), { error: CLIENTS_SPACE_MSG.noSpace });
});

test("API: 2 câu lỗi mới → 422; câu đã đăng ký dịch", () => {
  assert.equal(clientApiErrorStatus(CLIENTS_SPACE_MSG.wrongSpace), 422);
  assert.equal(clientApiErrorStatus(CLIENTS_SPACE_MSG.noSpace), 422);
  for (const msg of Object.values(CLIENTS_SPACE_MSG)) assert.ok(Object.values(SERVER_ERROR_SOURCES).includes(msg), msg);
});

test("createCustomer: chọn space Clients TRƯỚC kiểm quyền và trước khi ghi — mọi đường tạo khách lẻ đi qua", () => {
  const crm = src("src/actions/crm.ts");
  const body = crm.slice(crm.indexOf("export async function createCustomer("), crm.indexOf("export async function updateCustomer("));
  const guard = body.indexOf("resolveCustomerCreateSpaceId(data?.spaceId)");
  assert.ok(guard > 0, "createCustomer phải gọi resolveCustomerCreateSpaceId");
  assert.ok(guard < body.indexOf("assertSpaceAccess(session, target"), "chọn space trước kiểm quyền");
  assert.ok(guard < body.indexOf("db.$transaction"), "chọn space trước khi ghi");
  // Form cũ, Create Studio, màn Khách hàng, API, MCP đều gọi createCustomer.
  for (const file of ["src/actions/clients-screen.ts", "src/lib/crm/client-studio-server.ts", "src/lib/crm/clients-server.ts", "src/lib/mcp/tools-crm.ts", "src/components/spaces/customer-list.tsx"]) {
    assert.match(src(file), /createCustomer\(/, file);
  }
});

test("Create Studio / màn Khách hàng chặn space khác Clients trước khi kiểm trùng tên / MST", () => {
  const studio = src("src/lib/crm/client-studio-server.ts");
  const create = studio.slice(studio.indexOf("export async function createClientStudio("));
  assert.ok(create.indexOf("resolveCustomerCreateSpaceId(spaceId)") < create.indexOf("nameConflict(sid"));
  assert.match(studio.slice(studio.indexOf("export async function loadClientStudioForm("), studio.indexOf("const dupRef")), /resolveCustomerCreateSpaceId\(spaceId\)/);
  assert.match(src("src/actions/clients-screen.ts"), /assertSpaceAccess\(session, await resolveCustomerCreateSpaceId\(spaceId\), "read"\)/);
});

test("API không còn 422 'gửi kèm space_id'; MCP create_customer chỉ lấy space Clients", () => {
  const api = src("src/lib/crm/clients-server.ts");
  const create = api.slice(api.indexOf("export async function createClient("), api.indexOf("export async function patchClient("));
  assert.doesNotMatch(create, /spaceRequired|clientsSpaceIds/);
  const mcp = src("src/lib/mcp/tools-crm.ts");
  const tool = mcp.slice(mcp.indexOf("create_customer: async"), mcp.indexOf("update_customer: async"));
  assert.match(tool, /customerCreateSpaceOf\(session, args\)/);
  assert.doesNotMatch(tool, /pickSpace/);
});

test("Giao diện: không còn hộp Chọn không gian cho khách; menu Khách chỉ space Clients; nút Tạo khách xét quyền ở space Clients (AC1, AC4)", () => {
  const flows = src("src/components/quick-create/quick-create-flows.tsx");
  assert.doesNotMatch(flows, /SpacePickerDialog|chonSpaceCRMDeLuu/);
  assert.match(src("src/actions/quick-create.ts"), /customer: canClient && isClientsSpace\(s\) && \(await canAccessSpace\(session, s\.id, "customer\.create"\)\)/);
  assert.match(src("src/app/(dashboard)/spaces/[spaceId]/customers/page.tsx"), /viewer\.can\.createClient && \(await canCreateCustomerIn\(session, spaceId\)\)/);
  assert.match(src("src/app/(dashboard)/spaces/[spaceId]/customers/new/page.tsx"), /viewer\.canCreate && \(await canCreateCustomerIn\(session, spaceId\)\)/);
});
