import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ALL_VIEW_SCOPE,
  canOpenCustomer,
  canViewCustomerProject,
  customerProjectViewWhere,
  canViewWorkItem,
  customerViewWhere,
  isCustomerReadOnly,
  canSetCustomerTeam,
  finTaskWriteBlocked,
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

// ---------- Dựng dữ liệu: bảng teams V6.3 — mgr1 quản lý t1 + t1b, t2 do head2 quản lý (head2 không có vai v63_mgr) ----------
// Anna chốt 19/12: team của khách = crm_customer.team_id (bảng teams, KHÔNG suy ra từ phòng ban HR); Manager = vai v63_mgr (OGS-166),
// team của Manager = teams.manager_id; team của người = User.team_id.

const TEAM_OF: Record<string, string | null> = {
  ceo: null,
  fin: null,
  ppl: null,
  mgr1: "t1",
  head2: "t2",
  staff1: "t1",
  staff1b: "t1b",
  staff2: "t2",
  nodept: null,
  mgrNoTeam: null,
  mgrOne: null,
};

const MANAGED: Record<string, string[]> = { mgr1: ["t1", "t1b"], head2: ["t2"], mgrOne: ["t2"] };

function viewer(userId: string, roleKeys: string[], extra: Partial<ViewerFacts> = {}): ViewerFacts {
  return {
    userId,
    isAdmin: false,
    isBot: false,
    roleKeys,
    teamId: TEAM_OF[userId] ?? null,
    managedTeamIds: MANAGED[userId] ?? [],
    ...extra,
  };
}

const SCOPES: Record<string, WorkViewScope> = {
  ceo: workViewScopeOf(viewer("ceo", ["v63_ceo"])),
  v63ceo: workViewScopeOf(viewer("v63ceo", ["v63_ceo", "dev"])),
  admin: workViewScopeOf(viewer("admin", [], { isAdmin: true })),
  bot: workViewScopeOf(viewer("bot", ["dev"], { isBot: true })),
  fin: workViewScopeOf(viewer("fin", ["v63_fin", "accountant"])),
  ppl: workViewScopeOf(viewer("ppl", ["v63_ppl", "hr_admin"])),
  mgr1: workViewScopeOf(viewer("mgr1", ["v63_mgr"])),
  // Là manager_id của team t2 nhưng không có vai v63_mgr → Staff (vai trò quyết định quyền).
  head2: workViewScopeOf(viewer("head2", ["operation"])),
  staff1: workViewScopeOf(viewer("staff1", ["v63_staff"])),
  staff2: workViewScopeOf(viewer("staff2", ["sale"])),
  nodept: workViewScopeOf(viewer("nodept", [])),
  mgrNoTeam: workViewScopeOf(viewer("mgrNoTeam", ["v63_mgr"])),
  mgrOne: workViewScopeOf(viewer("mgrOne", ["v63_mgr"])),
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

/** Khách: người phụ trách + team_id gắn trên khách (độc lập với team của người phụ trách). */
interface Cust {
  owner: string | null;
  team: string | null;
}
const K = (team: string | null, owner: string | null = null): Cust => ({ owner, team });

/** Việc: không gian + người làm / người tạo / khách / riêng tư. teamId = work_item.team_id (phòng ban HR, OGS-171) — không ảnh hưởng. */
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
    assigneeId: f.assigneeId ?? null,
    reporterId: f.reporterId ?? null,
    isPrivate: f.isPrivate ?? false,
    assigneeTeamId: f.assigneeId ? (TEAM_OF[f.assigneeId] ?? null) : null,
    reporterTeamId: f.reporterId ? (TEAM_OF[f.reporterId] ?? null) : null,
    customerTeamIds: all.map((c) => c.team),
    customerOwnerIds: all.map((c) => c.owner),
    subtaskPeopleIds: f.subtaskAssignee ? [f.subtaskAssignee] : [],
  };
}

/** Bản ghi giống kết quả Prisma để chạy điều kiện where trong bộ nhớ. */
function record(f: Fixture) {
  const sp = f.space === "legacy" ? { area: null, workspace: null } : SPACE[f.space];
  const user = (id: string | null | undefined) => (id ? { id, teamId: TEAM_OF[id] ?? null } : null);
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
    } else if ("none" in c) {
      if (((value as unknown[]) ?? []).some((v) => matches(v, c.none as Record<string, unknown>))) return false;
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

test("nhóm vai trò: CEO / Admin, Finance, People, Manager (v63_mgr), Staff; chỉ đọc vai V6.3 (OGS-226); không có vai V6.3 → Staff", () => {
  assert.deepEqual(viewGroupsOf({ isAdmin: true, roleKeys: [] }), ["ceo"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["v63_ceo", "v63_fin"] }), ["ceo"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["v63_ceo"] }), ["ceo"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["v63_fin"] }), ["finance"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["v63_ppl"] }), ["people"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["v63_mgr"] }), ["manager"]);
  // Có vai V6.3 → role cũ đi kèm (sale, accountant…) không thêm nhóm (OGS-226 bỏ vai cũ).
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["v63_mgr", "sale"] }), ["manager"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["v63_staff"] }), ["staff"]);
  // OGS-272: role của vai đã bỏ Kinh doanh & Vận hành (chưa chạy SQL đổi vai) xem việc như Quản lý kinh doanh (theo team).
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["v63_salesops"] }), ["manager"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["v63_salesops", "sale"] }), ["manager"]);
  // Vai cũ không kèm vai V6.3 → như người chưa có vai (Staff).
  for (const k of ["ceo", "accountant", "hr_admin", "sale", "operation"]) assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: [k] }), ["staff"], k);
  // Vai riêng "commercial_manager" không còn (dùng chung v63_mgr) → Staff.
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["commercial_manager"] }), ["staff"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["dev"] }), ["staff"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: [] }), ["staff"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["v63_finppl", "accountant", "hr_admin"] }), ["finance", "people"]);
});

test("team theo bảng teams: Manager = các team mình là manager_id + team mình; Staff = User.team_id; manager_id không có vai v63_mgr = Staff", () => {
  const mgr = SCOPES.mgr1;
  assert.ok(mgr.kind === "limited");
  assert.deepEqual(mgr.groups, ["manager"]);
  assert.deepEqual(mgr.clientTeamIds, ["t1", "t1b"]);
  assert.deepEqual(mgr.internalTeamIds, ["t1", "t1b"]);
  const head = SCOPES.head2;
  assert.ok(head.kind === "limited");
  assert.deepEqual(head.groups, ["staff"]);
  assert.deepEqual(head.clientTeamIds, ["t2"]);
  assert.deepEqual(head.internalTeamIds, []);
  const staff = SCOPES.staff1;
  assert.ok(staff.kind === "limited");
  assert.deepEqual(staff.clientTeamIds, ["t1"]);
  assert.deepEqual(staff.internalTeamIds, []);
  const noTeam = SCOPES.mgrNoTeam;
  assert.ok(noTeam.kind === "limited");
  assert.deepEqual(noTeam.clientTeamIds, []);
  const one = SCOPES.mgrOne;
  assert.ok(one.kind === "limited");
  assert.deepEqual(one.clientTeamIds, ["t2"]);
  // Finance / People không dùng team.
  const fin = SCOPES.fin;
  assert.ok(fin.kind === "limited");
  assert.deepEqual(fin.clientTeamIds, []);
  for (const who of ["ceo", "v63ceo", "admin", "bot"]) assert.equal(SCOPES[who].kind, "all", who);
  assert.deepEqual(SCOPES.bot, ALL_VIEW_SCOPE);
  assert.deepEqual(workViewWhere(SCOPES.ceo), {});
  assert.deepEqual(workViewWhere(ALL_VIEW_SCOPE), {});
});

test("team gán cho khách mới = team của người tạo (bảng teams); bot / người không có team → chưa gắn", () => {
  assert.equal(newCustomerTeamId(SCOPES.mgr1), "t1");
  assert.equal(newCustomerTeamId(SCOPES.staff2), "t2");
  assert.equal(newCustomerTeamId(SCOPES.staff1), "t1");
  // Manager chưa vào team nào nhưng quản lý đúng 1 team → team đó.
  assert.equal(newCustomerTeamId(SCOPES.mgrOne), "t2");
  assert.equal(newCustomerTeamId(SCOPES.mgrNoTeam), null);
  assert.equal(newCustomerTeamId(SCOPES.nodept), null);
  assert.equal(newCustomerTeamId(SCOPES.ceo), null);
  assert.equal(newCustomerTeamId(workViewScopeOf(viewer("ceoT", ["v63_ceo"], { teamId: "t2" }))), "t2");
  assert.equal(newCustomerTeamId(SCOPES.admin), null);
  assert.equal(newCustomerTeamId(SCOPES.bot), null);
  assert.equal(newCustomerTeamId(workViewScopeOf(viewer("botT", [], { isBot: true, teamId: "t1" }))), null);
  assert.equal(newCustomerTeamId(SCOPES.fin), null);
  assert.equal(newCustomerTeamId(SCOPES.ppl), null);
});

// ---------- Ma trận 5 vai trò × Không gian (AC1, AC2, AC5) ----------

test("Nội bộ (business, ai_os, việc cũ chưa có area): CEO tất cả, Manager việc có người làm / người tạo thuộc team mình, còn lại chỉ việc của mình", () => {
  for (const space of ["business", "ai_os", "legacy"] as const) {
    assert.equal(row({ space, assigneeId: "staff2", reporterId: "staff2" }), "ceo", space);
    assert.equal(row({ space, assigneeId: "staff1b", reporterId: "staff2" }), "ceo,mgr1", space);
    assert.equal(row({ space, assigneeId: "staff2", reporterId: "staff1" }), "ceo,mgr1,staff1", space);
    assert.equal(row({ space, assigneeId: "fin" }), "ceo,fin", space);
    assert.equal(row({ space, reporterId: "ppl" }), "ceo,ppl", space);
    // work_item.team_id (phòng ban HR, OGS-171) không mở rộng quyền xem.
    assert.equal(row({ space, teamId: "t1" }), "ceo", space);
  }
  // Staff cùng team không thấy việc của đồng nghiệp ở Nội bộ.
  assert.equal(sees("staff1", { space: "business", assigneeId: "mgr1" }), false);
  // manager_id của team t2 nhưng không có vai v63_mgr = Staff.
  assert.equal(sees("head2", { space: "business", assigneeId: "staff2" }), false);
  // Manager quản lý t2 (không là thành viên) thấy việc của thành viên t2.
  assert.equal(sees("mgrOne", { space: "business", assigneeId: "staff2" }), true);
});

test("Clients Commercial: theo team_id của khách (bảng teams), không theo team người phụ trách; trừ Riêng tư; Finance, People không thấy", () => {
  assert.equal(row({ space: "client", customers: [K("t1")], assigneeId: "staff2" }), "ceo,mgr1,staff1");
  // Khách gắn team t1b (mgr1 cũng quản lý): Manager thấy, Staff team t1 không.
  assert.equal(row({ space: "client", customers: [K("t1b")] }), "ceo,mgr1");
  assert.equal(row({ space: "client", customers: [K("t2")] }), "ceo");
  // Người phụ trách thuộc team t1 nhưng khách gắn team t2 → theo team của khách (người phụ trách vẫn thấy).
  assert.equal(row({ space: "client", customers: [K("t2", "staff2")] }), "ceo");
  assert.equal(row({ space: "client", customers: [K("t2", "mgr1")] }), "ceo,mgr1");
  assert.equal(sees("staff1", { space: "client", customers: [K("t2", "mgr1")] }), false);
  // work_item.team_id (phòng ban HR) không thay team của khách.
  assert.equal(row({ space: "client", teamId: "t1", customers: [K(null)] }), "ceo");
  // Riêng tư: chỉ CEO + người làm / người tạo.
  assert.equal(row({ space: "client", customers: [K("t1")], isPrivate: true }), "ceo");
  assert.equal(row({ space: "client", customers: [K("t1")], isPrivate: true, assigneeId: "staff1" }), "ceo,staff1");
  // Khách chưa gắn team: chỉ CEO + người phụ trách khách.
  assert.equal(row({ space: "client", customers: [K(null)] }), "ceo");
  assert.equal(row({ space: "client", customers: [K(null, "staff1")] }), "ceo,staff1");
  assert.equal(row({ space: "client" }), "ceo");
  // Việc gắn 2 khách: 1 khách thuộc team là đủ.
  assert.equal(row({ space: "client", customers: [K("t2"), K("t1")] }), "ceo,mgr1,staff1");
  // Deal: khách ở cột customerId; người phụ trách Deal luôn thấy.
  assert.equal(row({ space: "client", dealCustomer: K("t1") }), "ceo,mgr1,staff1");
  assert.equal(row({ space: "client", dealCustomer: K("t2") }), "ceo");
  assert.equal(row({ space: "client", dealCustomer: K("t2"), ownerId: "staff1" }), "ceo,staff1");
  // Người không có team: chỉ thấy khách mình phụ trách.
  assert.equal(sees("nodept", { space: "client", customers: [K(null, "nodept")] }), true);
  assert.equal(sees("nodept", { space: "client", customers: [K("t1")] }), false);
  assert.equal(sees("mgrNoTeam", { space: "client", customers: [K("t1")] }), false);
  assert.equal(sees("mgrOne", { space: "client", customers: [K("t2")] }), true);
  // Vai CEO V6.3 thấy tất cả.
  assert.equal(sees("v63ceo", { space: "client", customers: [K("t2")], isPrivate: true }), true);
});

test("Clients việc FIN gắn khách: CEO, Finance mọi khách; Manager / Staff theo team (AC2)", () => {
  assert.equal(row({ space: "clientFin", customers: [K("t2")] }), "ceo,fin");
  assert.equal(row({ space: "clientFin", customers: [K("t1")] }), "ceo,fin,mgr1,staff1");
  assert.equal(row({ space: "clientFin", customers: [K(null)] }), "ceo,fin");
  assert.equal(row({ space: "clientFin" }), "ceo,fin");
});

test("Finance & Legal: CEO, Finance · People: CEO, People (+ người làm / người tạo)", () => {
  assert.equal(row({ space: "finance", teamId: "t1" }), "ceo,fin");
  assert.equal(row({ space: "people", teamId: "t1" }), "ceo,ppl");
  assert.equal(row({ space: "finance", assigneeId: "staff1" }), "ceo,fin,staff1");
  assert.equal(row({ space: "people", reporterId: "mgr1" }), "ceo,ppl,mgr1");
});

test("người làm / người tạo luôn thấy, kể cả khách thuộc team khác (AC4)", () => {
  assert.equal(sees("staff1", { space: "client", customers: [K("t2")], assigneeId: "staff1" }), true);
  assert.equal(sees("staff1", { space: "client", customers: [K("t2")], reporterId: "staff1" }), true);
  assert.equal(sees("staff1", { space: "client", customers: [K("t2")] }), false);
  // Việc con (Subtask) mình làm: thấy việc cha để mở việc con.
  assert.equal(sees("staff1", { space: "client", customers: [K("t2")], subtaskAssignee: "staff1" }), true);
  assert.equal(sees("staff1", { space: "finance", subtaskAssignee: "staff1" }), true);
  assert.equal(sees("staff1", { space: "finance", subtaskAssignee: "staff2" }), false);
});

test("where Prisma khớp luật trên mọi tổ hợp vai trò × Không gian × quan hệ", () => {
  const spaces = ["business", "ai_os", "legacy", "client", "clientFin", "finance", "people"] as const;
  const people = [null, "ceo", "fin", "ppl", "mgr1", "staff1", "staff1b", "staff2", "nodept"];
  const teams = [null, "t1", "t1b", "t2"];
  let n = 0;
  for (const who of Object.keys(SCOPES)) {
    for (const space of spaces) {
      for (const p of people) {
        for (const isPrivate of [false, true]) {
          for (const teamId of [null, "t1", "t2"]) {
            for (const ct of teams) {
              sees(who, { space, assigneeId: p, teamId, isPrivate, customers: p ? [K(ct, p)] : [] });
              sees(who, { space, reporterId: p, teamId, isPrivate, customers: [K("t2", "staff2"), K(ct, p)] });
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
  for (const c of [K("t1"), K("t1b"), K("t2"), K(null), K(null, "staff2")]) {
    assert.equal(opens("ceo", c), true);
    assert.equal(opens("fin", c), true);
    assert.equal(opens("ppl", c), false);
    assert.equal(opens("bot", c), true);
  }
  assert.equal(opens("mgr1", K("t1b")), true);
  assert.equal(opens("mgr1", K("t2")), false);
  assert.equal(opens("mgr1", K("t2", "mgr1")), true);
  assert.equal(opens("staff1", K("t1")), true);
  assert.equal(opens("staff1", K("t1b")), false);
  assert.equal(opens("staff1", K("t2")), false);
  // Người phụ trách thuộc team mình nhưng khách gắn team khác → không mở (team theo khách).
  assert.equal(opens("staff1", K("t2", "mgr1")), false);
  assert.equal(opens("staff1", K(null)), false);
  assert.equal(opens("staff1", K(null, "staff1")), true);
  assert.equal(opens("nodept", K(null, "nodept")), true);
  assert.equal(opens("nodept", K("t1")), false);
});

// ---------- Dự án gắn khách (OGS-170 — API agent /projects) ----------

function seesProject(who: string, customers: Cust[]): boolean {
  const scope = SCOPES[who];
  const byRule = canViewCustomerProject(scope, customers.map((c) => ({ ownerId: c.owner, teamId: c.team })));
  const rec = { id: "p1", crmCustomerLinks: customers.map((c) => ({ customer: { id: "c", ownerId: c.owner, teamId: c.team } })) };
  assert.equal(matches(rec, customerProjectViewWhere(scope) as Record<string, unknown>), byRule, `${who} ${JSON.stringify(customers)}`);
  return byRule;
}

test("OGS-170 dự án gắn khách: chỉ khi có khách trong phạm vi xem; dự án không gắn khách giữ luật cũ (AC3)", () => {
  for (const who of ["ceo", "fin", "bot", "admin"]) {
    assert.equal(seesProject(who, [K("t2")]), true, who);
    assert.deepEqual(customerProjectViewWhere(SCOPES[who]), {}, who);
  }
  // Không gắn khách → ai cũng qua lớp này (luật xem dự án hiện có quyết).
  for (const who of ["ppl", "mgr1", "staff1", "nodept"]) assert.equal(seesProject(who, []), true, who);
  assert.equal(seesProject("staff1", [K("t1")]), true);
  assert.equal(seesProject("staff1", [K("t2")]), false);
  assert.equal(seesProject("staff1", [K(null, "staff1")]), true);
  assert.equal(seesProject("staff1", [K(null)]), false);
  // Gắn 2 khách, 1 trong phạm vi → thấy.
  assert.equal(seesProject("staff1", [K("t2"), K("t1")]), true);
  assert.equal(seesProject("mgr1", [K("t1b")]), true);
  assert.equal(seesProject("mgr1", [K("t2")]), false);
  assert.equal(seesProject("ppl", [K("t1")]), false);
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

test("OGS-201: CEO chỉ xem / duyệt việc FIN — tạo / sửa / xoá bị chặn; Finance, Admin, bot, CEO kèm Finance không bị chặn", () => {
  assert.equal(SCOPES.ceo.kind === "all" && SCOPES.ceo.finTaskReadOnly, true);
  assert.equal(SCOPES.v63ceo.kind === "all" && SCOPES.v63ceo.finTaskReadOnly, true);
  for (const key of ["issue.create", "issue.edit", "issue.edit_own", "issue.delete", "issue.delete_own", "space.manage"]) {
    assert.equal(finTaskWriteBlocked(SCOPES.ceo, "FINANCE", key), true, key);
    assert.equal(finTaskWriteBlocked(SCOPES.ceo, "PEOPLE", key), false, key);
  }
  // Xem, bình luận, duyệt (decideTaskReview chỉ cần quyền xem) vẫn được.
  assert.equal(finTaskWriteBlocked(SCOPES.ceo, "FINANCE", "space.view"), false);
  assert.equal(finTaskWriteBlocked(SCOPES.ceo, "FINANCE", "comment.create"), false);
  for (const who of ["admin", "bot", "fin"]) assert.equal(finTaskWriteBlocked(SCOPES[who], "FINANCE", "issue.edit"), false, who);
  const ceoFin = workViewScopeOf(viewer("ceoFin", ["v63_ceo", "v63_fin"]));
  assert.equal(finTaskWriteBlocked(ceoFin, "FINANCE", "issue.edit"), false);
  assert.equal(finTaskWriteBlocked(undefined, "FINANCE", "issue.edit"), false);
});
