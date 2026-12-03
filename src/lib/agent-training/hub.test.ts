import { test } from "node:test";
import { instanceRoleLabel } from "./types";
import assert from "node:assert/strict";
import {
  agentRoleOf,
  agentRoleLabel,
  agentUsesKnowledge,
  buildHubAgents,
  hubQuery,
  isAgentRunning,
  legacyTrainingHref,
  overviewHref,
  parseHubSelection,
  RUNNING_WINDOW_MIN,
  visibleAgentTabs,
  type HubAgentView,
  type HubBotRow,
  type HubProfileRow,
} from "./hub";

const NOW = new Date("2026-11-11T08:00:00Z");
const minAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);

test("agentUsesKnowledge: mục không ghi vai (dùng chung) hoặc có vai của agent; pm cũ = po", () => {
  assert.equal(agentUsesKnowledge([], "dev"), true, "dùng chung");
  assert.equal(agentUsesKnowledge(["dev"], "dev"), true);
  assert.equal(agentUsesKnowledge(["po", "dev"], "dev"), true);
  assert.equal(agentUsesKnowledge(["tester"], "dev"), false);
  assert.equal(agentUsesKnowledge(["pm"], "po"), true, "tên cũ pm");
});

test("agentRoleOf: hồ sơ vai trước, rồi ảnh /agents/<vai>.svg, rồi username agent-<vai>; không đoán được → null", () => {
  const bot = { username: "agent-dev", avatarUrl: "/agents/tester.svg" };
  assert.equal(agentRoleOf(bot, ["review", "dev"]), "review", "hồ sơ mới nhất thắng");
  assert.equal(agentRoleOf(bot, ["lạ"]), "tester", "hồ sơ lạ → ảnh");
  assert.equal(agentRoleOf({ username: "agent-dev", avatarUrl: null }, []), "dev");
  assert.equal(agentRoleOf({ username: "agent_pm", avatarUrl: null }, []), "po");
  assert.equal(agentRoleOf({ username: "tro-ly-thang", avatarUrl: "https://r2/x.png" }, []), null);
});

test("isAgentRunning: thấy trong 15 phút gần nhất", () => {
  assert.equal(isAgentRunning(null, NOW), false);
  assert.equal(isAgentRunning(minAgo(RUNNING_WINDOW_MIN), NOW), true);
  assert.equal(isAgentRunning(minAgo(RUNNING_WINDOW_MIN + 1), NOW), false);
  assert.equal(isAgentRunning("không phải ngày", NOW), false);
});

test("buildHubAgents: bỏ bot không rõ vai, đếm chờ duyệt theo vai, đang chạy theo token / hồ sơ, xếp theo vai", () => {
  const bots: HubBotRow[] = [
    { id: "t1", name: "Agent Tester", username: "agent-tester", avatarUrl: null, tokenLastUsed: [minAgo(3)] },
    { id: "p1", name: "Agent PO", username: "agent-po", avatarUrl: "/agents/po.svg", tokenLastUsed: [null, minAgo(120)] },
    { id: "x1", name: "Trợ lý", username: "tro-ly", avatarUrl: null, tokenLastUsed: [minAgo(1)] },
  ];
  const profiles: HubProfileRow[] = [
    { userId: "p1", agentName: "po", role: "po", model: "opus-old", effort: null, limits: {}, reportedAt: minAgo(600) },
    { userId: "p1", agentName: "po", role: "po", model: "opus", effort: "high", limits: { maxTurns: 80 }, reportedAt: minAgo(10) },
    { userId: "p1", agentName: "po-10", role: "po", model: "claude-sonnet-5-5", effort: null, limits: null, reportedAt: minAgo(30) },
    { userId: "p1", agentName: "po-2", role: "po", model: "claude-opus-5-5", effort: "low", limits: { maxTurns: 40 }, reportedAt: minAgo(20) },
  ];
  const drafts = [[], ["tester"], ["po", "dev"], ["dev"]];
  const agents = buildHubAgents(bots, profiles, drafts, NOW);
  assert.deepEqual(
    agents.map((a) => [a.id, a.role, a.model, a.running, a.draftCount]),
    [
      ["p1", "po", "opus", true, 2],
      ["t1", "tester", null, true, 2],
    ],
  );
  assert.equal(agents[0].lastSeenAt, minAgo(10).toISOString(), "hồ sơ mới hơn token");
  assert.deepEqual(
    agents[0].configs.map((c) => [c.agentName, c.model, c.effort, c.maxTurns]),
    [
      ["po", "opus", "high", 80],
      ["po-2", "claude-opus-5-5", "low", 40],
      ["po-10", "claude-sonnet-5-5", null, null],
    ],
    "mỗi bản chạy 1 dòng (bản báo mới nhất), xếp theo tên",
  );
  assert.deepEqual(agents[1].configs, []);
  assert.equal(buildHubAgents([{ ...bots[0], tokenLastUsed: [minAgo(60)] }], [], [], NOW)[0].running, false);
});

const agent = (id: string, role: HubAgentView["role"]): HubAgentView => ({
  id,
  name: id,
  roleLabel: role,
  avatarUrl: null,
  role,
  model: null,
  configs: [],
  running: false,
  lastSeenAt: null,
  draftCount: 0,
});
const AGENTS = [agent("dev1", "dev"), agent("dev2", "dev"), agent("tester1", "tester")];

test("parseHubSelection: ?agent= chọn agent + lọc theo vai; ?role= (link cũ) → agent đầu tiên của vai; lạ → Tất cả", () => {
  const byId = parseHubSelection({ agent: "dev2", status: "DRAFT" }, AGENTS);
  assert.equal(byId.agent?.id, "dev2");
  assert.equal(byId.filters.role, "dev");
  assert.equal(byId.filters.status, "DRAFT");

  const byRole = parseHubSelection({ role: "tester" }, AGENTS);
  assert.equal(byRole.agent?.id, "tester1");
  assert.equal(byRole.filters.role, "tester");

  const roleNoAgent = parseHubSelection({ role: "po" }, AGENTS);
  assert.equal(roleNoAgent.agent, null);
  assert.equal(roleNoAgent.filters.role, "po", "không agent nào của vai → vẫn lọc theo vai");

  const gone = parseHubSelection({ agent: "khongcon" }, AGENTS);
  assert.equal(gone.agent, null);
  assert.equal(gone.filters.role, null);
  assert.equal(parseHubSelection({ agent: "../x" }, AGENTS).agent, null);
});

test("hubQuery: agent đứng đầu, bỏ vai khi có agent, bỏ giá trị mặc định", () => {
  const filters = { role: "dev" as const, kind: "LESSON" as const, scope: "shared", status: "DRAFT" as const, q: "ngày giờ" };
  assert.equal(hubQuery(filters, "dev1"), "?agent=dev1&kind=LESSON&scope=shared&status=DRAFT&q=ng%C3%A0y+gi%E1%BB%9D");
  assert.equal(hubQuery(filters, null), "?role=dev&kind=LESSON&scope=shared&status=DRAFT&q=ng%C3%A0y+gi%E1%BB%9D");
  assert.equal(hubQuery({ role: null, kind: null, scope: null, status: "ACTIVE", q: null }, null), "");
  assert.equal(overviewHref("DRAFT"), "/users/agents?status=DRAFT");
  assert.equal(overviewHref("ACTIVE"), "/users/agents");
});

test("đường dẫn cũ: training giữ bộ lọc, Hồ sơ vai → lọc theo vai", () => {
  assert.equal(legacyTrainingHref({}), "/users/agents");
  assert.equal(legacyTrainingHref({ role: "dev", status: "DRAFT", kind: "LESSON", q: "x" }), "/users/agents?role=dev&kind=LESSON&status=DRAFT&q=x");
  assert.equal(legacyTrainingHref({ view: "roles", role: "uiux", status: "DRAFT" }), "/users/agents?role=uiux");
  assert.equal(legacyTrainingHref({ view: "roles" }), "/users/agents");
  assert.equal(legacyTrainingHref({ status: "lạ", scope: "../x" }), "/users/agents", "giá trị lạ bỏ qua");
});

test("visibleAgentTabs: Admin thấy mọi tab; người khác chỉ Kiến thức, Bộ nhớ, Quy trình", () => {
  assert.equal(visibleAgentTabs(true).length, 8);
  assert.deepEqual(visibleAgentTabs(false).map((t) => t.label), ["Kiến thức", "Bộ nhớ", "Quy trình"]);
});

test("agentRoleLabel: Agent Sales Admin (bộ chạy ketoan) hiện Sales, Agent Kế Toán vẫn Kế toán", () => {
  assert.equal(agentRoleLabel("ketoan", { username: "sales-admin-ai" }, []), "Sales Admin");
  assert.equal(agentRoleLabel("ketoan", { username: "x" }, ["salesadmin"]), "Sales Admin");
  assert.equal(agentRoleLabel("ketoan", { username: "ke-toan-ai" }, ["ketoan"]), "Kế toán");
  assert.equal(agentRoleLabel("dev", { username: "agent-dev" }, ["dev-1"]), "Dev");
});

test("instanceRoleLabel: bản chạy salesadmin (vai ketoan) → Sales; ketoan → Kế toán; vai khác giữ nguyên", () => {
  assert.equal(instanceRoleLabel("ketoan", "salesadmin"), "Sales Admin");
  assert.equal(instanceRoleLabel("ketoan", "ketoan"), "Kế toán");
  assert.equal(instanceRoleLabel("dev", "dev-1"), "Dev");
  assert.equal(instanceRoleLabel("ketoan", null), "Kế toán");
});
