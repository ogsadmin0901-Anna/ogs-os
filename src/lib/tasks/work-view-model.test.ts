import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ALL_VIEW_SCOPE,
  canOpenCustomer,
  canViewWorkItem,
  customerViewWhere,
  deptSubtree,
  isCustomerReadOnly,
  canSetCustomerTeam,
  isCustomerWriteKey,
  newCustomerTeamId,
  withMinimalCustomerContext,
  viewGroupsOf,
  workViewScopeOf,
  workViewWhere,
  type ViewItemFacts,
  type ViewerFacts,
  type WorkViewScope,
} from "./work-view-model";
import type { WorkAreaValue, WorkWorkspaceValue } from "./task-area-model";

// ---------- Dựng dữ liệu: 2 team (T1 = d1 + phòng con d1c, T2 = d2), khách gắn team bằng team_id ----------
// Anna chốt 19/12: team của khách = crm_customer.team_id (KHÔNG suy ra từ phòng ban người phụ trách); Manager = vai commercial_manager.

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
  head2: "d2",
  staff1: "d1",
  staff1c: "d1c",
  staff2: "d2",
  nodept: null,
  mgrNoDept: null,
};

function viewer(userId: string, roleKeys: string[], extra: Partial<ViewerFacts> = {}): ViewerFacts {
  return {
    userId,
    isAdmin: false,
    isBot: false,
    roleKeys,
    primaryDeptId: DEPT_OF[userId] ?? null,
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
  mgr1: workViewScopeOf(viewer("mgr1", ["commercial_manager"])),
  // Trưởng phòng ở sơ đồ HR nhưng không có vai Commercial Manager → Staff.
  head2: workViewScopeOf(viewer("head2", ["operation"])),
  staff1: workViewScopeOf(viewer("staff1", ["sale"])),
  staff2: workViewScopeOf(viewer("staff2", ["sale"])),
  nodept: workViewScopeOf(viewer("nodept", [])),
  mgrNoDept: workViewScopeOf(viewer("mgrNoDept", ["commercial_manager"])),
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

/** Khách: người phụ trách + team_id gắn trên khách (độc lập với phòng ban của người phụ trách). */
interface Cust {
  owner: string | null;
  team: string | null;
}
const K = (team: string | null, owner: string | null = null): Cust => ({ owner, team });

/** Việc: không gian + team gắn / người làm / người tạo / khách / riêng tư. */
interface Fixture {
  space: Space | "legacy";
  teamId?: string | null;
  assigneeId?: string | null;
  reporterId?: string | null;
  customers?: Cust[];
  isPrivate?: boolean;
  subtaskAssignee?: string | null;
  /** Khách của Deal (cột customerId). */
  dealCustomer?: Cust | null;
  ownerId?: string | null;
}

function facts(f: Fixture): ViewItemFacts {
  const sp = f.space === "legacy" ? { area: null, workspace: null } : SPACE[f.space];
  const all = [...(f.customers ?? []), ...(f.dealCustomer ? [f.dealCustomer] : [])];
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
    customerTeamIds: all.map((c) => c.team),
    customerOwnerIds: all.map((c) => c.owner),
    subtaskPeopleIds: f.subtaskAssignee ? [f.subtaskAssignee] : [],
  };
}

/** Bản ghi giống kết quả Prisma để chạy điều kiện where trong bộ nhớ. */
function record(f: Fixture) {
  const sp = f.space === "legacy" ? { area: null, workspace: null } : SPACE[f.space];
  const user = (id: string | null | undefined) => (id ? { id, employee: { departmentId: DEPT_OF[id] ?? null } } : null);
  const cust = (c: Cust) => ({ ownerId: c.owner, teamId: c.team, owner: user(c.owner) });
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
    crmCustomerLinks: (f.customers ?? []).map((c) => ({ customer: cust(c) })),
    customer: f.dealCustomer ? cust(f.dealCustomer) : null,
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

test("nhóm vai trò: CEO / Admin, Finance, People, Manager (vai Commercial Manager), Staff; nhiều vai trò → hợp", () => {
  assert.deepEqual(viewGroupsOf({ isAdmin: true, roleKeys: [] }), ["ceo"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["ceo", "accountant"] }), ["ceo"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["accountant"] }), ["finance"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["hr_admin"] }), ["people"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["commercial_manager"] }), ["manager"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["commercial_manager", "sale"] }), ["manager", "staff"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["dev"] }), ["staff"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: [] }), ["staff"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["accountant", "hr_admin"] }), ["finance", "people"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["accountant", "sale"] }), ["finance", "staff"]);
});

test("team của Manager = phòng ban chính + phòng con; Staff = phòng chính (trưởng phòng HR không tự thành Manager); bot / CEO không giới hạn", () => {
  assert.deepEqual(deptSubtree(["d1"], DEPTS), ["d1", "d1c"]);
  assert.deepEqual(deptSubtree(["x"], [{ id: "x", parentId: "y" }, { id: "y", parentId: "x" }]), ["x", "y"]);
  const mgr = SCOPES.mgr1;
  assert.ok(mgr.kind === "limited");
  assert.deepEqual(mgr.groups, ["manager"]);
  assert.deepEqual(mgr.clientTeamIds, ["d1", "d1c"]);
  assert.deepEqual(mgr.internalTeamIds, ["d1", "d1c"]);
  const head = SCOPES.head2;
  assert.ok(head.kind === "limited");
  assert.deepEqual(head.groups, ["staff"]);
  assert.deepEqual(head.internalTeamIds, []);
  const staff = SCOPES.staff1;
  assert.ok(staff.kind === "limited");
  assert.deepEqual(staff.clientTeamIds, ["d1"]);
  assert.deepEqual(staff.internalTeamIds, []);
  const noDept = SCOPES.mgrNoDept;
  assert.ok(noDept.kind === "limited");
  assert.deepEqual(noDept.clientTeamIds, []);
  assert.deepEqual(SCOPES.ceo, ALL_VIEW_SCOPE);
  assert.deepEqual(SCOPES.admin, ALL_VIEW_SCOPE);
  assert.deepEqual(SCOPES.bot, ALL_VIEW_SCOPE);
  assert.deepEqual(workViewWhere(ALL_VIEW_SCOPE), {});
});

test("team gán cho khách mới: Manager / Staff → phòng ban chính; CEO / Admin / bot / Finance / People → chưa gắn", () => {
  assert.equal(newCustomerTeamId(SCOPES.mgr1), "d1");
  assert.equal(newCustomerTeamId(SCOPES.staff2), "d2");
  assert.equal(newCustomerTeamId(SCOPES.nodept), null);
  assert.equal(newCustomerTeamId(SCOPES.ceo), null);
  assert.equal(newCustomerTeamId(SCOPES.admin), null);
  assert.equal(newCustomerTeamId(SCOPES.bot), null);
  assert.equal(newCustomerTeamId(SCOPES.fin), null);
  assert.equal(newCustomerTeamId(SCOPES.ppl), null);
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
  // Trưởng phòng HR không có vai Commercial Manager = Staff.
  assert.equal(sees("head2", { space: "business", teamId: "d2", assigneeId: "staff2" }), false);
});

test("Clients Commercial: theo team_id của khách / việc, không theo phòng ban người phụ trách; trừ Riêng tư; Finance, People không thấy", () => {
  assert.equal(row({ space: "client", customers: [K("d1")], assigneeId: "staff2" }), "ceo,mgr1,staff1");
  // Khách gắn team phòng con d1c: Manager thấy, Staff phòng d1 không.
  assert.equal(row({ space: "client", customers: [K("d1c")] }), "ceo,mgr1");
  assert.equal(row({ space: "client", customers: [K("d2")] }), "ceo");
  // Người phụ trách thuộc phòng d1 nhưng khách gắn team d2 → theo team của khách.
  assert.equal(row({ space: "client", customers: [K("d2", "staff2")] }), "ceo");
  assert.equal(row({ space: "client", customers: [K("d2", "mgr1")] }), "ceo,mgr1");
  assert.equal(sees("staff1", { space: "client", customers: [K("d2", "mgr1")] }), false);
  // Việc gắn team (team_id của việc) mà khách chưa gắn team.
  assert.equal(row({ space: "client", teamId: "d1", customers: [K(null)] }), "ceo,mgr1,staff1");
  assert.equal(row({ space: "client", teamId: "d2", customers: [K(null)] }), "ceo");
  // Riêng tư: chỉ CEO + người làm / người tạo.
  assert.equal(row({ space: "client", customers: [K("d1")], isPrivate: true }), "ceo");
  assert.equal(row({ space: "client", customers: [K("d1")], isPrivate: true, assigneeId: "staff1" }), "ceo,staff1");
  // Khách chưa gắn team: chỉ CEO + người phụ trách khách.
  assert.equal(row({ space: "client", customers: [K(null)] }), "ceo");
  assert.equal(row({ space: "client", customers: [K(null, "staff1")] }), "ceo,staff1");
  assert.equal(row({ space: "client" }), "ceo");
  // Việc gắn 2 khách: 1 khách thuộc team là đủ.
  assert.equal(row({ space: "client", customers: [K("d2"), K("d1")] }), "ceo,mgr1,staff1");
  // Deal: khách ở cột customerId; người phụ trách Deal luôn thấy.
  assert.equal(row({ space: "client", dealCustomer: K("d1") }), "ceo,mgr1,staff1");
  assert.equal(row({ space: "client", dealCustomer: K("d2") }), "ceo");
  assert.equal(row({ space: "client", dealCustomer: K("d2"), ownerId: "staff1" }), "ceo,staff1");
  // Người không có phòng ban: chỉ thấy khách mình phụ trách.
  assert.equal(sees("nodept", { space: "client", customers: [K(null, "nodept")] }), true);
  assert.equal(sees("nodept", { space: "client", customers: [K("d1")] }), false);
  assert.equal(sees("mgrNoDept", { space: "client", customers: [K("d1")] }), false);
});

test("Clients việc FIN gắn khách: CEO, Finance mọi khách; Manager / Staff theo team (AC2)", () => {
  assert.equal(row({ space: "clientFin", customers: [K("d2")] }), "ceo,fin");
  assert.equal(row({ space: "clientFin", customers: [K("d1")] }), "ceo,fin,mgr1,staff1");
  assert.equal(row({ space: "clientFin", customers: [K(null)] }), "ceo,fin");
  assert.equal(row({ space: "clientFin" }), "ceo,fin");
});

test("Finance & Legal: CEO, Finance · People: CEO, People (+ người làm / người tạo)", () => {
  assert.equal(row({ space: "finance", teamId: "d1" }), "ceo,fin");
  assert.equal(row({ space: "people", teamId: "d1" }), "ceo,ppl");
  assert.equal(row({ space: "finance", assigneeId: "staff1" }), "ceo,fin,staff1");
  assert.equal(row({ space: "people", reporterId: "mgr1" }), "ceo,ppl,mgr1");
});

test("người làm / người tạo luôn thấy, kể cả khách thuộc team khác (AC4)", () => {
  assert.equal(sees("staff1", { space: "client", customers: [K("d2")], assigneeId: "staff1" }), true);
  assert.equal(sees("staff1", { space: "client", customers: [K("d2")], reporterId: "staff1" }), true);
  assert.equal(sees("staff1", { space: "client", customers: [K("d2")] }), false);
  // Việc con (Subtask) mình làm: thấy việc cha để mở việc con.
  assert.equal(sees("staff1", { space: "client", customers: [K("d2")], subtaskAssignee: "staff1" }), true);
  assert.equal(sees("staff1", { space: "finance", subtaskAssignee: "staff1" }), true);
  assert.equal(sees("staff1", { space: "finance", subtaskAssignee: "staff2" }), false);
});

test("where Prisma khớp luật trên mọi tổ hợp vai trò × Không gian × quan hệ", () => {
  const spaces = ["business", "ai_os", "legacy", "client", "clientFin", "finance", "people"] as const;
  const people = [null, "ceo", "fin", "ppl", "mgr1", "staff1", "staff1c", "staff2", "nodept"];
  const teams = [null, "d1", "d1c", "d2"];
  let n = 0;
  for (const who of Object.keys(SCOPES)) {
    for (const space of spaces) {
      for (const p of people) {
        for (const isPrivate of [false, true]) {
          for (const teamId of [null, "d1", "d2"]) {
            for (const ct of teams) {
              sees(who, { space, assigneeId: p, teamId, isPrivate, customers: p ? [K(ct, p)] : [] });
              sees(who, { space, reporterId: p, teamId, isPrivate, customers: [K("d2", "staff2"), K(ct, p)] });
              sees(who, { space, teamId, isPrivate, customers: [K(ct, p)], subtaskAssignee: p });
              sees(who, { space, teamId, isPrivate, dealCustomer: K(ct, p), ownerId: p });
              n += 4;
            }
          }
        }
      }
    }
  }
  assert.ok(n > 1000);
});

// ---------- Hồ sơ khách ----------

function opens(who: string, c: Cust): boolean {
  const scope = SCOPES[who];
  const byRule = canOpenCustomer(scope, { ownerId: c.owner, teamId: c.team });
  const rec = { id: "c1", ownerId: c.owner, teamId: c.team };
  assert.equal(matches(rec, customerViewWhere(scope) as Record<string, unknown>), byRule, `${who} ${JSON.stringify(c)}`);
  return byRule;
}

test("hồ sơ khách: CEO / Finance mọi khách; Manager / Staff khách gắn team mình hoặc mình phụ trách; People không (AC3, AC4)", () => {
  for (const c of [K("d1"), K("d1c"), K("d2"), K(null), K(null, "staff2")]) {
    assert.equal(opens("ceo", c), true);
    assert.equal(opens("fin", c), true);
    assert.equal(opens("ppl", c), false);
    assert.equal(opens("bot", c), true);
  }
  assert.equal(opens("mgr1", K("d1c")), true);
  assert.equal(opens("mgr1", K("d2")), false);
  assert.equal(opens("mgr1", K("d2", "mgr1")), true);
  assert.equal(opens("staff1", K("d1")), true);
  assert.equal(opens("staff1", K("d1c")), false);
  assert.equal(opens("staff1", K("d2")), false);
  // Người phụ trách thuộc team mình nhưng khách gắn team khác → không mở (team theo khách).
  assert.equal(opens("staff1", K("d2", "mgr1")), false);
  assert.equal(opens("staff1", K(null)), false);
  assert.equal(opens("staff1", K(null, "staff1")), true);
  assert.equal(opens("nodept", K(null, "nodept")), true);
  assert.equal(opens("nodept", K("d1")), false);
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

test("gắn nhóm phụ trách cho khách: chỉ CEO / Admin, không bot", () => {
  assert.equal(canSetCustomerTeam(SCOPES.ceo, false), true);
  assert.equal(canSetCustomerTeam(SCOPES.admin, false), true);
  assert.equal(canSetCustomerTeam(SCOPES.bot, true), false);
  for (const who of ["fin", "ppl", "mgr1", "staff1"]) assert.equal(canSetCustomerTeam(SCOPES[who], false), false, who);
});

test("ngữ cảnh tối thiểu: bỏ trường Deal / tài chính ở máy chủ, khách chỉ còn tên, lịch sử bỏ dòng Deal (mục 7)", () => {
  const item = {
    id: "w1",
    title: "Việc",
    dealValue: 1_000_000,
    profit: 200_000,
    probability: 50,
    stage: { id: "s", name: "Won" },
    approvedBudget: 5,
    customer: { id: "c1", name: "Khách A", company: "Cty A" },
    activities: [{ field: "dealValue", oldValue: "1", newValue: "2" }, { field: "status", oldValue: "TODO", newValue: "DONE" }],
  };
  const out = withMinimalCustomerContext(item);
  assert.equal(out.dealValue, null);
  assert.equal(out.profit, null);
  assert.equal(out.probability, null);
  assert.equal(out.stage, null);
  assert.equal(out.approvedBudget, null);
  assert.deepEqual(out.customer, { id: "c1", name: "Khách A", company: null });
  assert.deepEqual(out.activities.map((a) => a.field), ["status"]);
  assert.equal(out.title, "Việc");
  assert.equal("quoteUrl" in out, false);
  assert.equal(item.dealValue, 1_000_000);
});
