import { test } from "node:test";
import assert from "node:assert/strict";
import { TOOL_DEFS, assertKnownArgs } from "./tool-defs";
import { ToolInputError } from "./tool-error";
import {
  CRM_TOOL_DEFS,
  WRITE_MARK,
  activityTypeArg,
  chooseSpaceMessage,
  contactChannelArg,
  contactRoleArg,
  currencyArg,
  customerRefArg,
  customerWritePlan,
  dealChannelArg,
  dealRefArg,
  dealWritePlan,
  mcpLogText,
  moneyOrNull,
  nameKey,
  needsHandoverNotice,
  noCrmViewMessage,
  pickByName,
  pickPerson,
  tagsOrNull,
  ymdOrNull,
} from "./crm-model";

const def = (name: string) => {
  const d = TOOL_DEFS.find((t) => t.name === name);
  assert.ok(d, `thiếu công cụ ${name}`);
  return d;
};

const CRM_TOOLS = [
  "search_customers",
  "get_customer",
  "create_customer",
  "update_customer",
  "add_customer_contact",
  "add_customer_activity",
  "create_deal",
  "update_deal",
];

test("8 CRM tools are registered; write tools are marked WRITE, read tools are read-only", () => {
  assert.deepEqual(CRM_TOOL_DEFS.map((t) => t.name).sort(), [...CRM_TOOLS].sort());
  for (const name of CRM_TOOLS) def(name);
  for (const t of CRM_TOOL_DEFS) {
    const writes = !t.annotations.readOnlyHint;
    assert.equal(t.description.startsWith(WRITE_MARK), writes, t.name);
    assert.equal(t.annotations.destructiveHint, false);
  }
  assert.equal(def("search_customers").annotations.readOnlyHint, true);
  assert.equal(def("get_customer").annotations.readOnlyHint, true);
});

test("CRM tools never accept a CUS / DEAL code to create, nor a Deal Status", () => {
  for (const name of ["create_customer", "update_customer"]) assert.equal("code" in def(name).inputSchema.properties, false);
  for (const name of ["create_deal", "update_deal"]) {
    const props = def(name).inputSchema.properties;
    assert.equal("status" in props || "deal_status" in props || "code" in props, false, name);
  }
  assert.throws(() => assertKnownArgs(def("update_deal"), { deal: "DEAL001", status: "WON" }), /Không nhận tham số: status/);
  assert.throws(() => assertKnownArgs(def("create_customer"), { name: "A", code: "CUS999" }), /Không nhận tham số: code/);
  assert.throws(() => assertKnownArgs(def("create_customer"), {}), /Thiếu tham số: name/);
  assert.throws(() => assertKnownArgs(def("create_deal"), { customer: "CUS001" }), /Thiếu tham số: title/);
});

test("pickByName matches catalog names ignoring case / spaces / accents, else lists the right names", () => {
  const items = [
    { id: "1", name: "Pitching" },
    { id: "2", name: "Dealing contract" },
    { id: "3", name: "Inactive/ Closed" },
    { id: "4", name: "Giới thiệu" },
  ];
  assert.equal(pickByName("Stage", "  pitching ", items).id, "1");
  assert.equal(pickByName("Stage", "DEALING   CONTRACT", items).id, "2");
  assert.equal(pickByName("Stage", "inactive/closed", items).id, "3");
  assert.equal(pickByName("Nguồn lead", "gioi thieu", items).id, "4");
  assert.throws(
    () => pickByName("Stage", "Won", items),
    (err: unknown) => err instanceof ToolInputError && /Stage "Won" không có trong danh mục\. Chọn 1 trong: Pitching, Dealing contract/.test(err.message),
  );
  assert.throws(() => pickByName("Ngành", "F&B", []), /Danh mục Ngành của space đang trống/);
  assert.equal(nameKey(" Inactive /  Closed "), "inactive/closed");
});

test("pickPerson matches username (strip @, any case) or a unique full name, else lists usernames", () => {
  const people = [
    { id: "u1", username: "an.thien", name: "Thiên An" },
    { id: "u2", username: "binh.lt", name: "Lê Bình" },
  ];
  assert.equal(pickPerson("PIC", "@An.Thien", people).id, "u1");
  assert.equal(pickPerson("PIC", "lê bình", people).id, "u2");
  assert.throws(() => pickPerson("PIC", "nobody", people), /PIC "nobody" không phải thành viên space\. Chọn 1 trong: an\.thien \(Thiên An\), binh\.lt/);
});

test("enum arguments accept codes and Vietnamese words", () => {
  assert.equal(activityTypeArg("họp"), "MEETING");
  assert.equal(activityTypeArg("Gọi"), "CALL");
  assert.equal(activityTypeArg("email"), "EMAIL");
  assert.equal(activityTypeArg("ghi chú"), "NOTE");
  assert.throws(() => activityTypeArg("visit"), /"type" chỉ nhận: MEETING, CALL, EMAIL, NOTE/);
  assert.equal(contactRoleArg("Kế toán"), "ACCOUNTING");
  assert.equal(contactRoleArg("DECISION"), "DECISION");
  assert.equal(contactChannelArg("zalo"), "ZALO");
  assert.equal(contactChannelArg("điện thoại"), "PHONE");
  assert.equal(dealChannelArg("Direct"), "DIRECT");
  assert.equal(dealChannelArg(null), null);
  assert.throws(() => dealChannelArg("Facebook"), /"channel" chỉ nhận: DIRECT, PMAX/);
  assert.equal(currencyArg("usd"), "USD");
  assert.throws(() => currencyArg("JPY"), ToolInputError);
});

test("value readers: dates, money, tags", () => {
  assert.equal(ymdOrNull({}, "d"), undefined);
  assert.equal(ymdOrNull({ d: null }, "d"), null);
  assert.equal(ymdOrNull({ d: "2026-12-31" }, "d"), "2026-12-31");
  assert.throws(() => ymdOrNull({ d: "31/12/2026" }, "d"), /phải dạng YYYY-MM-DD/);
  assert.equal(moneyOrNull({ v: 150000000 }, "v"), 150000000);
  assert.equal(moneyOrNull({ v: null }, "v"), null);
  assert.throws(() => moneyOrNull({ v: "150tr" }, "v"), ToolInputError);
  assert.throws(() => moneyOrNull({ v: -1 }, "v"), ToolInputError);
  assert.equal(tagsOrNull({ tags: ["vip", " vip ", "hn", ""] }), "vip, hn");
  assert.equal(tagsOrNull({ tags: "vip, hn" }), "vip, hn");
  assert.equal(tagsOrNull({ tags: [] }), null);
  assert.throws(() => tagsOrNull({ tags: [1] }), ToolInputError);
});

test("customerWritePlan maps tool keys to web action fields; create ignores nulls, update clears", () => {
  const create = customerWritePlan(
    { name: " Khách Test MCP ", brand: "LSOUL", legacy_code: "KH000123", province: "Hà Nội", pic: "an.thien", industry: null, tags: ["a"] },
    "create",
  );
  // OGS-93: legacy_code (Mã cũ) không còn nhận — bỏ qua, không ghi.
  assert.deepEqual(create.text, { name: "Khách Test MCP", brand: "LSOUL", tags: "a" });
  assert.deepEqual(create.profile, { province: "Hà Nội" });
  assert.deepEqual(create.refs, { pic: "an.thien" });
  const update = customerWritePlan({ customer: "CUS001", website: null, profile_status: "Active", legal_entity: "Cty A" }, "update");
  assert.deepEqual(update.text, { website: null, legalEntity: "Cty A" });
  assert.deepEqual(update.refs, { profile_status: "Active" });
  assert.deepEqual(update.keys.sort(), ["legal_entity", "profile_status", "website"]);
  assert.throws(() => customerWritePlan({ profile_status: null }, "update"), /"profile_status" không bỏ trống được/);
  assert.throws(() => customerWritePlan({ name: "  " }, "update"), /"name" không được để trống/);
  assert.deepEqual(customerWritePlan({ customer: "CUS001" }, "update").keys, []);
});

test("dealWritePlan maps tool keys to createWorkItem / updateWorkItem fields", () => {
  const plan = dealWritePlan({
    deal: "DEAL001",
    title: "Gói SEO 2027",
    stage: "Cancel",
    value: 120000000,
    currency: "vnd",
    channel: "pmax",
    expected_close_date: "2027-01-15",
    loss_reason: "Khách dừng ngân sách",
    pic: "binh.lt",
  });
  assert.deepEqual(plan.fields, {
    title: "Gói SEO 2027",
    dealValue: 120000000,
    currency: "VND",
    channel: "PMAX",
    expectedCloseDate: "2027-01-15",
    lossReason: "Khách dừng ngân sách",
  });
  assert.deepEqual(plan.refs, { stage: "Cancel", pic: "binh.lt" });
  assert.throws(() => dealWritePlan({ stage: null }), /"stage" không bỏ trống được/);
  assert.deepEqual(dealWritePlan({ deal: "DEAL001" }).keys, []);
});

test("customer / deal references", () => {
  assert.equal(customerRefArg({ customer: " CUS012 " }), "CUS012");
  assert.throws(() => customerRefArg({}), /Thiếu "customer"/);
  assert.deepEqual(dealRefArg("deal007"), { kind: "dealCode", code: "DEAL007" });
  assert.deepEqual(dealRefArg("crm-12"), { kind: "taskKey", spaceKey: "CRM", number: 12 });
  assert.deepEqual(dealRefArg("cm1abcxyz"), { kind: "id", id: "cm1abcxyz" });
  assert.throws(() => dealRefArg(""), /Thiếu "deal"/);
});

test("messages: space choice, no CRM permission, history line, Won handover", () => {
  assert.equal(chooseSpaceMessage(["CRM", "SALES"]), "Bạn ở 2 space CRM: CRM, SALES. Hỏi người dùng rồi gọi lại với space (mã space).");
  assert.equal(noCrmViewMessage("CRM"), "Bạn không có quyền xem khách hàng ở space CRM");
  assert.equal(noCrmViewMessage(null), "Bạn không có quyền xem khách hàng ở space CRM nào");
  assert.equal(mcpLogText("Sửa", ["profile_status", "pic", "pic"]), "Sửa trạng thái hồ sơ, PIC");
  assert.equal(mcpLogText("Tạo khách"), "Tạo khách");
  assert.equal(needsHandoverNotice("OPEN", "WON", false), true);
  assert.equal(needsHandoverNotice("WON", "WON", false), false);
  assert.equal(needsHandoverNotice("OPEN", "WON", true), false);
  assert.equal(needsHandoverNotice("OPEN", "LOST", false), false);
});
