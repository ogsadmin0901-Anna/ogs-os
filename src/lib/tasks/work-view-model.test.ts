import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ALL_VIEW_SCOPE,
  canOpenCustomer,
  canViewWorkItem,
  customerViewWhere,
  deptSubtree,
  isCustomerReadOnly,
  isCustomerWriteKey,
  viewGroupsOf,
  workViewScopeOf,
  workViewWhere,
  type ViewItemFacts,
  type ViewerFacts,
  type WorkViewScope,
} from "./work-view-model";
import type { WorkAreaValue, WorkWorkspaceValue } from "./task-area-model";

// ---------- Dựng dữ liệu: 2 team (T1 = d1 + phòng con d1c, T2 = d2), khách của từng team ----------

const DEPTS = [
  { id: "d1", parentId: null },
  { id: "d1c", parentId: "d1" },
  { id: "d2", parentId: null },
  { id: "dfin", parentId: null },
  { id: "dhr", parentId: null },
];

const DEPT_OF: Record<string, string | null> = {
  ceo: null,
  fin: "dfin",
  ppl: "dhr",
  mgr1: "d1",
  staff1: "d1",
  staff1c: "d1c",
  staff2: "d2",
  nodept: null,
};

function viewer(userId: string, roleKeys: string[], extra: Partial<ViewerFacts> = {}): ViewerFacts {
  return {
    userId,
    isAdmin: false,
    isBot: false,
    roleKeys,
    primaryDeptId: DEPT_OF[userId] ?? null,
    headOfDeptIds: [],
    departments: DEPTS,
    ...extra,
  };
}

const SCOPES: Record<string, WorkViewScope> = {
  ceo: workViewScopeOf(viewer("ceo", ["ceo"])),
  admin: workViewScopeOf(viewer("admin", [], { isAdmin: true })),
  bot: workViewScopeOf(viewer("bot", ["dev"], { isBot: true })),
  fin: workViewScopeOf(viewer("fin", ["accountant"])),
  ppl: workViewScopeOf(viewer("ppl", ["hr_admin"])),
  mgr1: workViewScopeOf(viewer("mgr1", ["operation"], { headOfDeptIds: ["d1"] })),
  staff1: workViewScopeOf(viewer("staff1", ["sale"])),
  staff2: workViewScopeOf(viewer("staff2", ["sale"])),
  nodept: workViewScopeOf(viewer("nodept", [])),
};

type Space = "business" | "ai_os" | "client" | "clientFin" | "finance" | "people";
const SPACE: Record<Space, { area: WorkAreaValue; workspace: WorkWorkspaceValue }> = {
  business: { area: "INTERNAL", workspace: "business" },
  ai_os: { area: "INTERNAL", workspace: "ai_os" },
  client: { area: "CLIENTS", workspace: "client" },
  clientFin: { area: "CLIENTS", workspace: "finance_legal" },
  finance: { area: "FINANCE", workspace: "finance_legal" },
  people: { area: "PEOPLE", workspace: "people" },
};

/** Việc: không gian + team gắn / người làm / người tạo / khách (người phụ trách khách) / riêng tư. */
interface Fixture {
  space: Space | "legacy";
  teamId?: string | null;
  assigneeId?: string | null;
  reporterId?: string | null;
  customerOwners?: (string | null)[];
  isPrivate?: boolean;
  subtaskAssignee?: string | null;
  /** Khách của Deal (cột customerId) — người phụ trách khách. */
  dealCustomerOwner?: string | null;
  ownerId?: string | null;
}

function facts(f: Fixture): ViewItemFacts {
  const sp = f.space === "legacy" ? { area: null, workspace: null } : SPACE[f.space];
  const owners = [...(f.customerOwners ?? []), ...(f.dealCustomerOwner !== undefined ? [f.dealCustomerOwner] : [])];
  return {
    ownerId: f.ownerId ?? null,
    area: sp.area,
    workspace: sp.workspace,
    teamId: f.teamId ?? null,
    assigneeId: f.assigneeId ?? null,
    reporterId: f.reporterId ?? null,
    isPrivate: f.isPrivate ?? false,
    assigneeDeptId: f.assigneeId ? (DEPT_OF[f.assigneeId] ?? null) : null,
    reporterDeptId: f.reporterId ? (DEPT_OF[f.reporterId] ?? null) : null,
    customerTeamIds: owners.map((o) => (o ? (DEPT_OF[o] ?? null) : null)),
    customerOwnerIds: owners,
    subtaskPeopleIds: f.subtaskAssignee ? [f.subtaskAssignee] : [],
  };
}

/** Bản ghi giống kết quả Prisma để chạy điều kiện where trong bộ nhớ. */
function record(f: Fixture) {
  const sp = f.space === "legacy" ? { area: null, workspace: null } : SPACE[f.space];
  const user = (id: string | null | undefined) => (id ? { id, employee: { departmentId: DEPT_OF[id] ?? null } } : null);
  return {
    area: sp.area,
    workspace: sp.workspace,
    teamId: f.teamId ?? null,
    assigneeId: f.assigneeId ?? null,
    reporterId: f.reporterId ?? null,
    securityLevelId: f.isPrivate ? "lvl" : null,
    assignee: user(f.assigneeId),
    reporter: user(f.reporterId),
    ownerId: f.ownerId ?? null,
    crmCustomerLinks: (f.customerOwners ?? []).map((o) => ({ customer: { ownerId: o, owner: user(o) } })),
    customer: f.dealCustomerOwner !== undefined ? { ownerId: f.dealCustomerOwner, owner: user(f.dealCustomerOwner) } : null,
    subtasks: f.subtaskAssignee ? [{ assigneeId: f.subtaskAssignee, reporterId: null }] : [],
  };
}

/** Bộ chạy where Prisma tối giản (AND / OR / bằng / in / null / is / some / quan hệ lọc thẳng) — đủ cho workViewWhere / customerViewWhere. */
function matches(obj: unknown, where: Record<string, unknown>): boolean {
  const row = obj as Record<string, unknown>;
  for (const [key, cond] of Object.entries(where)) {
    if (key === "AND") {
      if (!(cond as Record<string, unknown>[]).every((w) => matches(row, w))) return false;
      continue;
    }
    if (key === "OR") {
      if (!(cond as Record<string, unknown>[]).some((w) => matches(row, w))) return false;
      continue;
    }
    const value = row[key];
    if (cond === null) {
      if (value !== null && value !== undefined) return false;
      continue;
    }
    if (typeof cond !== "object") {
      if (value !== cond) return false;
      continue;
    }
    const c = cond as Record<string, unknown>;
    if ("in" in c) {
      if (!(c.in as unknown[]).includes(value)) return false;
    } else if ("is" in c) {
      if (value === null || value === undefined || !matches(value, c.is as Record<string, unknown>)) return false;
    } else if ("some" in c) {
      if (!((value as unknown[]) ?? []).some((v) => matches(v, c.some as Record<string, unknown>))) return false;
    } else if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      // Quan hệ bắt buộc 1-1 lọc thẳng (không bọc is).
      if (!matches(value, c)) return false;
    } else throw new Error(`matches: chưa hỗ trợ ${key}`);
  }
  return true;
}

function sees(who: string, f: Fixture): boolean {
  const scope = SCOPES[who];
  const byRule = canViewWorkItem(scope, facts(f));
  const byWhere = matches(record(f), workViewWhere(scope) as Record<string, unknown>);
  assert.equal(byWhere, byRule, `where khác luật: ${who} ${JSON.stringify(f)}`);
  return byRule;
}

const ROLES = ["ceo", "fin", "ppl", "mgr1", "staff1"] as const;
function row(f: Fixture): string {
  return ROLES.map((r) => (sees(r, f) ? r : "")).filter(Boolean).join(",");
}

// ---------- Vai trò ----------

test("nhóm vai trò: CEO / Admin, Finance, People, Manager, Staff; nhiều vai trò → hợp", () => {
  assert.deepEqual(viewGroupsOf({ isAdmin: true, roleKeys: [], isDeptHead: false }), ["ceo"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["ceo", "accountant"], isDeptHead: true }), ["ceo"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["accountant"], isDeptHead: true }), ["finance"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["hr_admin"], isDeptHead: false }), ["people"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["dev"], isDeptHead: true }), ["manager"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["dev"], isDeptHead: false }), ["staff"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: [], isDeptHead: false }), ["staff"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["accountant", "hr_admin"], isDeptHead: false }), ["finance", "people"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["accountant", "sale"], isDeptHead: false }), ["finance", "staff"]);
});

test("team của Manager = phòng mình trưởng + phòng con; Staff = phòng chính; bot / CEO không giới hạn", () => {
  assert.deepEqual(deptSubtree(["d1"], DEPTS), ["d1", "d1c"]);
  assert.deepEqual(deptSubtree(["x"], [{ id: "x", parentId: "y" }, { id: "y", parentId: "x" }]), ["x", "y"]);
  const mgr = SCOPES.mgr1;
  assert.ok(mgr.kind === "limited");
  assert.deepEqual(mgr.clientTeamIds, ["d1", "d1c"]);
  assert.deepEqual(mgr.internalTeamIds, ["d1", "d1c"]);
  const staff = SCOPES.staff1;
  assert.ok(staff.kind === "limited");
  assert.deepEqual(staff.clientTeamIds, ["d1"]);
  assert.deepEqual(staff.internalTeamIds, []);
  assert.deepEqual(SCOPES.ceo, ALL_VIEW_SCOPE);
  assert.deepEqual(SCOPES.admin, ALL_VIEW_SCOPE);
  assert.deepEqual(SCOPES.bot, ALL_VIEW_SCOPE);
  assert.deepEqual(workViewWhere(ALL_VIEW_SCOPE), {});
});

// ---------- Ma trận 5 vai trò × Không gian (AC1, AC2, AC5) ----------

test("Nội bộ (business, ai_os, việc cũ chưa có area): CEO tất cả, Manager phần team, còn lại chỉ việc của mình", () => {
  for (const space of ["business", "ai_os", "legacy"] as const) {
    assert.equal(row({ space, teamId: "d2", assigneeId: "staff2", reporterId: "staff2" }), "ceo", space);
    assert.equal(row({ space, teamId: "d1", assigneeId: "staff2", reporterId: "staff2" }), "ceo,mgr1", space);
    assert.equal(row({ space, teamId: "d1c" }), "ceo,mgr1", space);
    assert.equal(row({ space, assigneeId: "staff1c", reporterId: "staff2" }), "ceo,mgr1", space);
    assert.equal(row({ space, assigneeId: "staff2", reporterId: "staff1" }), "ceo,mgr1,staff1", space);
    assert.equal(row({ space, assigneeId: "fin" }), "ceo,fin", space);
    assert.equal(row({ space, reporterId: "ppl" }), "ceo,ppl", space);
  }
  // Staff cùng team không thấy việc của đồng nghiệp ở Nội bộ.
  assert.equal(sees("staff1", { space: "business", teamId: "d1", assigneeId: "mgr1" }), false);
});

test("Clients Commercial: CEO tất cả, Manager / Staff khách team mình trừ Riêng tư, Finance và People không thấy", () => {
  assert.equal(row({ space: "client", customerOwners: ["staff1"], assigneeId: "staff2" }), "ceo,mgr1,staff1");
  // Khách của phòng con d1c: Manager thấy, Staff phòng d1 không.
  assert.equal(row({ space: "client", customerOwners: ["staff1c"] }), "ceo,mgr1");
  assert.equal(row({ space: "client", customerOwners: ["staff2"] }), "ceo");
  // Riêng tư: chỉ CEO + người làm / người tạo.
  assert.equal(row({ space: "client", customerOwners: ["staff1"], isPrivate: true }), "ceo");
  assert.equal(row({ space: "client", customerOwners: ["staff1"], isPrivate: true, assigneeId: "staff1" }), "ceo,staff1");
  // Khách chưa có người phụ trách: không thuộc team nào.
  assert.equal(row({ space: "client", customerOwners: [null] }), "ceo");
  assert.equal(row({ space: "client" }), "ceo");
  // Việc gắn 2 khách: 1 khách thuộc team là đủ.
  assert.equal(row({ space: "client", customerOwners: ["staff2", "staff1"] }), "ceo,mgr1,staff1");
  // Deal: khách ở cột customerId; người phụ trách Deal luôn thấy.
  assert.equal(row({ space: "client", dealCustomerOwner: "staff1" }), "ceo,mgr1,staff1");
  assert.equal(row({ space: "client", dealCustomerOwner: "staff2" }), "ceo");
  assert.equal(row({ space: "client", dealCustomerOwner: "staff2", ownerId: "staff1" }), "ceo,staff1");
  // Người phụ trách khách chưa có phòng ban vẫn thấy việc của khách mình.
  assert.equal(sees("nodept", { space: "client", customerOwners: ["nodept"] }), true);
  assert.equal(sees("nodept", { space: "client", customerOwners: ["staff1"] }), false);
});

test("Clients việc FIN gắn khách: CEO, Finance mọi khách; Manager / Staff theo team (AC2)", () => {
  assert.equal(row({ space: "clientFin", customerOwners: ["staff2"] }), "ceo,fin");
  assert.equal(row({ space: "clientFin", customerOwners: ["staff1"] }), "ceo,fin,mgr1,staff1");
  assert.equal(row({ space: "clientFin", customerOwners: [null] }), "ceo,fin");
  assert.equal(row({ space: "clientFin" }), "ceo,fin");
});

test("Finance & Legal: CEO, Finance · People: CEO, People (+ người làm / người tạo)", () => {
  assert.equal(row({ space: "finance", teamId: "d1" }), "ceo,fin");
  assert.equal(row({ space: "people", teamId: "d1" }), "ceo,ppl");
  assert.equal(row({ space: "finance", assigneeId: "staff1" }), "ceo,fin,staff1");
  assert.equal(row({ space: "people", reporterId: "mgr1" }), "ceo,ppl,mgr1");
});

test("người làm / người tạo luôn thấy, kể cả khách thuộc team khác (AC4)", () => {
  assert.equal(sees("staff1", { space: "client", customerOwners: ["staff2"], assigneeId: "staff1" }), true);
  assert.equal(sees("staff1", { space: "client", customerOwners: ["staff2"], reporterId: "staff1" }), true);
  assert.equal(sees("staff1", { space: "client", customerOwners: ["staff2"] }), false);
  // Việc con (Subtask) mình làm: thấy việc cha để mở việc con.
  assert.equal(sees("staff1", { space: "client", customerOwners: ["staff2"], subtaskAssignee: "staff1" }), true);
  assert.equal(sees("staff1", { space: "finance", subtaskAssignee: "staff1" }), true);
  assert.equal(sees("staff1", { space: "finance", subtaskAssignee: "staff2" }), false);
});

test("where Prisma khớp luật trên mọi tổ hợp vai trò × Không gian × quan hệ", () => {
  const spaces = ["business", "ai_os", "legacy", "client", "clientFin", "finance", "people"] as const;
  const people = [null, "ceo", "fin", "ppl", "mgr1", "staff1", "staff1c", "staff2", "nodept"];
  let n = 0;
  for (const who of Object.keys(SCOPES)) {
    for (const space of spaces) {
      for (const p of people) {
        for (const isPrivate of [false, true]) {
          for (const teamId of [null, "d1", "d2"]) {
            sees(who, { space, assigneeId: p, teamId, isPrivate, customerOwners: p ? [p] : [] });
            sees(who, { space, reporterId: p, teamId, isPrivate, customerOwners: ["staff2", p] });
            sees(who, { space, teamId, isPrivate, customerOwners: [p], subtaskAssignee: p });
            sees(who, { space, teamId, isPrivate, dealCustomerOwner: p, ownerId: p });
            n += 4;
          }
        }
      }
    }
  }
  assert.ok(n > 1000);
});

// ---------- Hồ sơ khách ----------

function opens(who: string, ownerId: string | null): boolean {
  const scope = SCOPES[who];
  const customer = { ownerId, ownerDeptId: ownerId ? (DEPT_OF[ownerId] ?? null) : null };
  const byRule = canOpenCustomer(scope, customer);
  const rec = { ownerId, owner: ownerId ? { employee: { departmentId: customer.ownerDeptId } } : null, id: "c1" };
  assert.equal(matches(rec, customerViewWhere(scope) as Record<string, unknown>), byRule, `${who} ${ownerId}`);
  return byRule;
}

test("hồ sơ khách: CEO / Finance mọi khách; Manager / Staff khách team mình hoặc mình phụ trách; People không (AC3, AC4)", () => {
  for (const owner of ["staff1", "staff1c", "staff2", null]) {
    assert.equal(opens("ceo", owner), true);
    assert.equal(opens("fin", owner), true);
    assert.equal(opens("ppl", owner), false);
  }
  assert.equal(opens("mgr1", "staff1c"), true);
  assert.equal(opens("mgr1", "staff2"), false);
  assert.equal(opens("staff1", "staff1"), true);
  assert.equal(opens("staff1", "mgr1"), true);
  assert.equal(opens("staff1", "staff1c"), false);
  assert.equal(opens("staff1", "staff2"), false);
  assert.equal(opens("staff1", null), false);
  assert.equal(opens("nodept", "nodept"), true);
  assert.equal(opens("bot", "staff2"), true);
});

test("Finance chỉ đọc hồ sơ khách: chặn quyền sửa customer.*, giữ quyền xem", () => {
  assert.equal(isCustomerReadOnly(SCOPES.fin), true);
  assert.equal(isCustomerReadOnly(SCOPES.ceo), false);
  assert.equal(isCustomerReadOnly(SCOPES.staff1), false);
  for (const key of ["customer.create", "customer.edit", "customer.edit_own", "customer.delete", "customer.delete_own", "customer.activity.delete"]) {
    assert.equal(isCustomerWriteKey(key), true, key);
  }
  for (const key of ["customer.finance.view", "customer.billing.view", "customer.export", "issue.create", "sales.view", "space.view"]) {
    assert.equal(isCustomerWriteKey(key), false, key);
  }
});
