// node:test — chạy: node --import tsx --test src/lib/crm/customer-code-change.test.ts
// OGS-93: đổi Mã KH (Admin hệ thống). Store giả lập 1 space CRM trong bộ nhớ, có transaction (lỗi → trả về trạng thái trước).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ActionError, actionErrorMessage } from "@/lib/action-error";
import { codeNumber, formatCode } from "@/lib/crm/codes";
import { changeCustomerCodeWith, type CustomerCodeStore } from "@/lib/crm/customer-code-change";
import {
  CUSTOMER_CODE_FIELD,
  CUSTOMER_CODE_FORMAT_ERROR,
  CUSTOMER_CODE_SAME,
  customerCodeFormatError,
  normalizeCustomerCodeInput,
  raisedCustomerCounter,
} from "@/lib/crm/customer-code-model";
import { changeLogWhere } from "@/lib/crm/customer-change-log-where";
import { changeFieldLabel } from "@/components/sales/customer/customer-change-format";
import { testTranslator } from "@/i18n/test-translator";

interface State {
  customers: { id: string; spaceId: string; name: string; code: string | null }[];
  counter: Map<string, number>;
  logs: { customerId: string; field: string; oldValue: string | null; newValue: string; userId: string }[];
  /** Deal / dự án / việc / hoạt động — nối khách theo id. */
  links: { kind: "deal" | "project" | "task" | "activity"; id: string; customerId: string }[];
}

const S = "space-crm";

function seed(): State {
  return {
    customers: [
      { id: "c-couple", spaceId: S, name: "Couple TX", code: "CUS004" },
      { id: "c-a", spaceId: S, name: "Khách A", code: "CUS002" },
      { id: "c-b", spaceId: S, name: "Khách B", code: "CUS003" },
      { id: "c-old", spaceId: S, name: "Khách cũ", code: "KH000007" },
      { id: "c-other-space", spaceId: "space-khac", name: "Khách space khác", code: "CUS001" },
    ],
    counter: new Map([[S, 4]]),
    logs: [],
    links: [
      { kind: "deal", id: "d1", customerId: "c-couple" },
      { kind: "project", id: "p1", customerId: "c-couple" },
      { kind: "task", id: "t1", customerId: "c-couple" },
      { kind: "activity", id: "a1", customerId: "c-couple" },
      { kind: "deal", id: "d2", customerId: "c-a" },
    ],
  };
}

const clone = (s: State): State => ({
  customers: s.customers.map((c) => ({ ...c })),
  counter: new Map(s.counter),
  logs: s.logs.map((l) => ({ ...l })),
  links: s.links.map((l) => ({ ...l })),
});

function storeOf(s: State): CustomerCodeStore {
  return {
    findCustomer: async (id) => s.customers.find((c) => c.id === id) ?? null,
    findCodeHolder: async (spaceId, code, exceptId) =>
      s.customers.find((c) => c.spaceId === spaceId && c.id !== exceptId && c.code?.toLowerCase() === code.toLowerCase()) ?? null,
    updateCode: async (id, code) => {
      const c = s.customers.find((x) => x.id === id)!;
      // Như unique (spaceId, code) của DB.
      if (s.customers.some((x) => x.id !== id && x.spaceId === c.spaceId && x.code === code)) throw Object.assign(new Error("unique"), { code: "P2002" });
      c.code = code;
    },
    raiseCustomerCounter: async (spaceId) => {
      const codes = s.customers.filter((c) => c.spaceId === spaceId).map((c) => c.code);
      s.counter.set(spaceId, raisedCustomerCounter(s.counter.get(spaceId), codes));
    },
    logChange: async (entry) => {
      s.logs.push(entry);
    },
  };
}

/** Như db.$transaction: lỗi → bỏ mọi thay đổi. */
async function inTx<T>(state: { current: State }, fn: (store: CustomerCodeStore) => Promise<T>): Promise<T> {
  const draft = clone(state.current);
  const out = await fn(storeOf(draft));
  state.current = draft;
  return out;
}

/** Như nextCustomerCode (codes.ts): bộ đếm + 1, bỏ qua số đã có khách dùng. */
function nextCode(s: State, spaceId: string): string {
  for (;;) {
    const current = s.counter.get(spaceId);
    const value =
      current === undefined
        ? Math.max(0, ...s.customers.filter((c) => c.spaceId === spaceId).map((c) => codeNumber(c.code, "CUS") ?? 0)) + 1
        : current + 1;
    s.counter.set(spaceId, value);
    const code = formatCode("CUS", value);
    if (!s.customers.some((c) => c.spaceId === spaceId && c.code === code)) return code;
  }
}

const errorText = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (err) {
    assert.ok(err instanceof ActionError, "lỗi nghiệp vụ là ActionError (màn hình đọc được câu báo)");
    return actionErrorMessage(err);
  }
  assert.fail("phải bị chặn");
};

test("định dạng: CUS + đúng 3 chữ số; chuẩn hoá khoảng trắng / chữ thường", () => {
  assert.equal(normalizeCustomerCodeInput(" cus001 "), "CUS001");
  assert.equal(normalizeCustomerCodeInput(42), "");
  for (const ok of ["CUS001", "CUS999", "CUS000"]) assert.equal(customerCodeFormatError(ok), null, ok);
  for (const bad of ["", "CUS1", "CUS01", "CUS1000", "KH000001", "CUS00A", "CUS-001", "XCUS001"]) {
    assert.equal(customerCodeFormatError(bad), CUSTOMER_CODE_FORMAT_ERROR, bad);
  }
});

test("AC2: đổi CUS004 → CUS001 — mã mới, lịch sử 'Mã KH' kèm người đổi; deal / dự án / việc / hoạt động vẫn gắn khách", async () => {
  const state = { current: seed() };
  const before = state.current.links.map((l) => ({ ...l }));
  const r = await inTx(state, (store) => changeCustomerCodeWith(store, { customerId: "c-couple", newCode: "CUS001", userId: "u-admin" }));
  assert.deepEqual(r, { customerId: "c-couple", spaceId: S, oldCode: "CUS004", newCode: "CUS001" });
  const s = state.current;
  assert.equal(s.customers.find((c) => c.id === "c-couple")!.code, "CUS001");
  assert.deepEqual(s.logs, [{ customerId: "c-couple", field: CUSTOMER_CODE_FIELD, oldValue: "CUS004", newValue: "CUS001", userId: "u-admin" }]);
  assert.equal(changeFieldLabel(testTranslator("components.sales.customer.customerChangeFormat"), CUSTOMER_CODE_FIELD, { people: new Map(), fields: new Map() }), "Mã KH", "hiện 'Mã KH: CUS004 → CUS001'");
  // Liên kết nối theo id khách → không đổi gì.
  assert.deepEqual(s.links, before);
  assert.deepEqual(s.links.filter((l) => l.customerId === "c-couple").map((l) => l.kind).sort(), ["activity", "deal", "project", "task"]);
  // Khách ở space khác cùng mã CUS001 không ảnh hưởng (kiểm trùng theo space).
  assert.equal(s.customers.find((c) => c.id === "c-other-space")!.code, "CUS001");
});

test("AC3: mã sai dạng / mã đã có khách khác giữ (nêu tên) / trùng mã hiện tại → chặn, không ghi gì", async () => {
  const state = { current: seed() };
  const snapshot = clone(state.current);
  const call = (newCode: unknown, customerId = "c-couple") =>
    errorText(inTx(state, (store) => changeCustomerCodeWith(store, { customerId, newCode, userId: "u-admin" })));
  assert.equal(await call("CUS01"), CUSTOMER_CODE_FORMAT_ERROR);
  assert.equal(await call("CUS1000"), CUSTOMER_CODE_FORMAT_ERROR);
  assert.equal(await call("KH000001"), CUSTOMER_CODE_FORMAT_ERROR);
  assert.equal(await call(null), CUSTOMER_CODE_FORMAT_ERROR);
  const taken = await call("cus002");
  assert.match(taken, /CUS002/);
  assert.match(taken, /"Khách A"/, "nêu tên khách đang giữ mã");
  assert.equal(await call("CUS004"), CUSTOMER_CODE_SAME);
  assert.match(await call("CUS001", "khong-co"), /không tồn tại/);
  assert.deepEqual(state.current, snapshot, "không ghi gì vào DB");
});

test("G4: khách mang mã KH… đổi được sang CUS###", async () => {
  const state = { current: seed() };
  await inTx(state, (store) => changeCustomerCodeWith(store, { customerId: "c-old", newCode: "CUS010", userId: "u-admin" }));
  assert.equal(state.current.customers.find((c) => c.id === "c-old")!.code, "CUS010");
  assert.equal(state.current.counter.get(S), 10, "đổi lên số lớn hơn bộ đếm → bộ đếm nâng theo");
});

test("AC5: sau khi đổi bộ đếm không lùi; khách tạo mới không nhận mã trùng", async () => {
  const state = { current: seed() };
  await inTx(state, (store) => changeCustomerCodeWith(store, { customerId: "c-couple", newCode: "CUS001", userId: "u-admin" }));
  assert.equal(state.current.counter.get(S), 4, "đổi xuống CUS001 → bộ đếm giữ 4, không lùi");
  const s = state.current;
  const fresh = nextCode(s, S);
  assert.equal(fresh, "CUS005", "CUS004 trống không bị cấp lại (G6)");
  s.customers.push({ id: "c-new", spaceId: S, name: "Khách mới", code: fresh });
  const codes = s.customers.filter((c) => c.spaceId === S).map((c) => c.code);
  assert.equal(new Set(codes).size, codes.length, "không mã trùng trong space");

  // Đổi lên mã lớn hơn bộ đếm (CUS020) rồi tạo mới → CUS021, không đụng CUS020.
  await inTx(state, (store) => changeCustomerCodeWith(store, { customerId: "c-b", newCode: "CUS020", userId: "u-admin" }));
  assert.equal(state.current.counter.get(S), 20);
  assert.equal(nextCode(state.current, S), "CUS021");
});

test("raisedCustomerCounter = max(bộ đếm, số CUS lớn nhất) — chưa có bộ đếm coi là 0, bỏ qua mã KH…", () => {
  assert.equal(raisedCustomerCounter(4, ["CUS001", "CUS002", "KH000099"]), 4);
  assert.equal(raisedCustomerCounter(4, ["CUS012"]), 12);
  assert.equal(raisedCustomerCounter(undefined, ["CUS003", null]), 3);
  assert.equal(raisedCustomerCounter(null, []), 0);
});

test("G2: Lịch sử thay đổi không trả dòng Mã cũ (legacyCode) cho ai; người thiếu quyền hoá đơn vẫn không thấy 3 trường hoá đơn", () => {
  const withBilling = changeLogWhere("c1", true);
  assert.deepEqual(withBilling, { customerId: "c1", field: { notIn: ["legacyCode"] } });
  const noBilling = changeLogWhere("c1", false) as { field: { notIn: string[] } };
  assert.ok(noBilling.field.notIn.includes("legacyCode"));
  assert.ok(noBilling.field.notIn.includes("taxCode"));
});

const ROOT = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");

test("AC4: action changeCustomerCode kiểm Admin hệ thống ở dòng đầu, ghi trong 1 transaction; nút chỉ hiện cho Admin hệ thống", () => {
  const crm = src("src/actions/crm.ts");
  const body = crm.slice(crm.indexOf("export async function changeCustomerCode("));
  assert.ok(body.length > 0, "có action changeCustomerCode");
  const lines = body.split("\n").slice(1, 4).map((l) => l.trim());
  assert.equal(lines[0], "const session = await requireAuth();");
  assert.equal(lines[1], "if (!isSystemAdmin(session)) throw new ActionError(CUSTOMER_CODE_ADMIN_ONLY);");
  assert.match(body.slice(0, body.indexOf("\n}\n")), /db\.\$transaction\(\(tx\) => changeCustomerCodeWith\(prismaCustomerCodeStore\(tx\)/);
  // Cờ hiện nút: Admin hệ thống (User.role ADMIN), không phải quyền space.
  assert.match(src("src/actions/crm-customer-360.ts"), /changeCode: access\.isSystemAdmin/);
  assert.match(src("src/lib/sales/access.ts"), /isSystemAdmin: session\.user\.role === "ADMIN"/);
  assert.match(src("src/components/sales/customer/customer-info-panel.tsx"), /canChangeCode && \(/);
});

test("AC5: bộ đếm nâng bằng GREATEST (không bao giờ hạ)", () => {
  const sql = src("src/lib/crm/customer-code-db.ts");
  assert.match(sql, /GREATEST\("crm_code_counter"\."value", EXCLUDED\."value"\)/);
});
