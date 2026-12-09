import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifyOsAction,
  fold,
  isBlockedOsAction,
  osCallSummary,
  OsCallError,
  osResultText,
  parseOsCall,
  searchOsActions,
  splitName,
  type OsActionMeta,
} from "./os-actions-model";

const meta = (module: string, name: string, doc = ""): OsActionMeta => ({ id: `${module}#${name}`, module, name, kind: classifyOsAction(name), doc, params: "input: { spaceId: string }" });

test("classifyOsAction: đọc theo tên; tên đọc mà có ghi → ghi; không rõ → ghi", () => {
  assert.equal(classifyOsAction("listStock"), "read");
  assert.equal(classifyOsAction("getSalesOrderDetail"), "read");
  assert.equal(classifyOsAction("searchCustomers"), "read");
  assert.equal(classifyOsAction("getOrCreateDraft"), "write");
  assert.equal(classifyOsAction("ensureClubBranchId"), "write");
  assert.equal(classifyOsAction("createWorkItem"), "write");
  assert.equal(classifyOsAction("deleteSalesOrder"), "write");
  assert.equal(classifyOsAction("balanceStockTake"), "write");
});

test("isBlockedOsAction: nhóm tự quản lý bot / quyền / tài khoản / chat; hàm ghi chạm quyền", () => {
  for (const m of ["agents", "agent-training", "finance-agent", "finance-contracts", "finance-invoices", "finance-periods", "commerce-ops", "commerce-ads", "data-hub-agents", "data-hub-kpi", "roles", "space-roles", "users", "profile", "chat", "google-account"]) {
    assert.equal(isBlockedOsAction(m, "listX", "read"), true, m);
  }
  // Mọi module chat (kể cả module mới ghép tên: project-chat của EXC-1561) — không để bot qua cổng toàn quyền đụng nhóm chat.
  for (const m of ["chat-attachments", "project-chat", "chat-search", "crm-chat"]) {
    assert.equal(isBlockedOsAction(m, "listX", "read"), true, m);
    assert.equal(isBlockedOsAction(m, "createX", "write"), true, m);
  }
  // Chữ "chat" nằm giữa một từ khác không bị chặn nhầm.
  assert.equal(isBlockedOsAction("chatbot-faq", "listX", "read"), false);
  assert.equal(isBlockedOsAction("spaces", "addSpaceMember", "write"), true);
  assert.equal(isBlockedOsAction("spaces", "getSpaceMembers", "read"), false);
  // Ô Quay video demo: bot đọc được, không tự bật.
  assert.equal(isBlockedOsAction("work-item-demo-video", "setWorkItemDemoVideo", "write"), true);
  assert.equal(isBlockedOsAction("work-item-demo-video", "getWorkItemDemoVideo", "read"), false);
  // Ô Agent bắt đầu từ: chỉ người hẹn giờ.
  assert.equal(isBlockedOsAction("work-item-agent-start", "setWorkItemAgentStartAt", "write"), true);
  assert.equal(isBlockedOsAction("sales/cash", "createCashTransaction", "write"), false);
  assert.equal(isBlockedOsAction("hrm", "listEmployees", "read"), false);
});

test("fold / splitName", () => {
  assert.equal(fold("Tồn Kho Đầu Kỳ"), "ton kho dau ky");
  assert.equal(splitName("listStockTakes"), "list stock takes");
});

test("searchOsActions: tiếng Việt → đúng chức năng, không khớp nhầm chuỗi con, mã chính xác", () => {
  const actions = [
    meta("sales/inventory", "listStock", "Tồn theo hàng hoá × kho"),
    meta("sales/inventory", "listMovements", "Thẻ kho: lịch sử nhập xuất"),
    meta("hrm", "listEmployees"),
    meta("work-items", "createWorkItem"),
    meta("misc", "getThing", "Không có gì liên quan"),
  ];
  const docs = { "sales/inventory": "Tồn kho theo hàng hoá × kho", hrm: "Nhân sự" };
  assert.equal(searchOsActions(actions, docs, "tồn kho")[0]?.name, "listStock");
  assert.equal(searchOsActions(actions, docs, "thẻ kho")[0]?.name, "listMovements");
  assert.equal(searchOsActions(actions, docs, "tạo công việc")[0]?.name, "createWorkItem");
  assert.equal(searchOsActions(actions, docs, "danh sách nhân viên")[0]?.name, "listEmployees");
  // "kho" không khớp "không".
  assert.ok(!searchOsActions(actions, docs, "kho").some((a) => a.name === "getThing"));
  assert.deepEqual(searchOsActions(actions, docs, "hrm#listEmployees").map((a) => a.id), ["hrm#listEmployees"]);
  assert.deepEqual(searchOsActions(actions, docs, "  "), []);
  assert.ok(searchOsActions(actions, docs, "kho", { kind: "write" }).every((a) => a.kind === "write"));
});

test("parseOsCall: mã + args; object đơn → [object]; sai → OsCallError", () => {
  assert.deepEqual(parseOsCall({ action: "sales/inventory#listStock", args: { spaceId: "s1" } }), { action: "sales/inventory#listStock", args: [{ spaceId: "s1" }] });
  assert.deepEqual(parseOsCall({ action: "spaces#getSpaces" }), { action: "spaces#getSpaces", args: [] });
  assert.throws(() => parseOsCall({ action: "listStock" }), OsCallError);
  assert.throws(() => parseOsCall({ action: "a#b", args: [1, 2, 3, 4, 5, 6, 7] }), OsCallError);
  assert.throws(() => parseOsCall({ action: "a#b", args: ["x".repeat(25_000)] }), OsCallError);
  assert.throws(() => parseOsCall(null), OsCallError);
});

test("osCallSummary do server viết từ đúng tham số; osResultText", () => {
  const m = meta("work-items", "deleteWorkItem", "Xoá việc");
  const s = osCallSummary(m, ["wi_1"], "khách huỷ");
  assert.match(s, /deleteWorkItem \(nhóm work-items\) — Xoá việc/);
  assert.match(s, /Mục đích: khách huỷ/);
  assert.match(s, /Dữ liệu gửi: "wi_1"/);
  assert.deepEqual(osResultText({ ok: false, error: "Thiếu quyền" }), { ok: false, text: "Thiếu quyền" });
  assert.deepEqual(osResultText(undefined), { ok: true, text: "đã thực hiện xong" });
  assert.deepEqual(osResultText({ id: "x", code: "DH01" }), { ok: true, text: 'đã thực hiện xong — kết quả: {"id":"x","code":"DH01"}' });
});

test("isGatewayBot: Agent Kế Toán và Agent Sales Admin dùng cổng toàn quyền; bot khác không", async () => {
  const { isGatewayBot } = await import("./os-actions-model");
  assert.equal(isGatewayBot("ke-toan-ai"), true);
  assert.equal(isGatewayBot("sales-admin-ai"), true);
  assert.equal(isGatewayBot("agent-dev"), false);
  assert.equal(isGatewayBot(null), false);
});
