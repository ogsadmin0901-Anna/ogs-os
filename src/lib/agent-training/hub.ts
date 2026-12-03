// Trang Agent AI (Users → Agent AI, spec docs/superpowers/specs/2026-11-11-agent-ai-hub-design.md): "Kiến thức" là trang chính —
// 3 ô tổng quan, cột "Xem theo" (Tất cả / từng agent), danh sách kiến thức lọc theo agent đang chọn; "Cài đặt" gom agent + repo.
// Hàm THUẦN (có test hub.test.ts): vai của 1 bot, "đang chạy", agent nào dùng mục nào, đọc / ghi lựa chọn trên URL, chuyển hướng
// đường dẫn cũ (/users/agents/training, /users/agents/repos). Client lẫn server dùng chung.

import { AGENT_ROLES, normalizeRole, type AgentRoleName, type MemoryStatus } from "@/lib/agent/memory-model";
import { instanceRoleLabel, parseTrainingFilters, ROLE_LABEL, trainingFiltersQuery, type TrainingFilters } from "@/lib/agent-training/types";
import { roleApplies } from "@/lib/agent-training/role-view";
import { toRunConfig, type AgentRunConfig } from "@/lib/agent/model-label";

export const HUB_PATH = "/users/agents";
export const SETTINGS_PATH = "/users/agents/settings";
/** Tab "Mức dùng" (token Claude + request từng agent — actions/agent-usage.ts). */
export const USAGE_PATH = "/users/agents/usage";
export const REPOS_PATH = "/users/agents/repos";
/** Tab "Chờ phát hành" (việc agent đã gộp, chưa lên production — actions/release-pending.ts). */
export const RELEASES_PATH = "/users/agents/releases";
/** Tab "Bộ nhớ" (Bộ nhớ công ty: Công ty → Sản phẩm → Dự án — actions/corp-memory.ts, spec 2026-11-18-corp-memory-design.md). */
export const MEMORY_PATH = "/users/agents/memory";
/** Tab "Quy trình" (quy trình agent theo loại việc — actions/agent-workflow.ts). */
export const WORKFLOW_PATH = "/users/agents/workflow";
/** Tab "Group nhận demo" (group chat nhận video demo của bot Tester theo sản phẩm / repo — actions/demo-routes.ts). */
export const DEMO_ROUTES_PATH = "/users/agents/demo-groups";

/** Lỗi khi bot / tài khoản hệ thống gọi các thao tác dạy agent (mọi người thật đều dạy được — owner 2026-11-27). */
export const TRAINER_ONLY = "Chỉ người dùng mới dạy agent được, bot không được";

/**
 * Các tab của Agent AI. Owner 2026-11-27: mở cho MỌI NGƯỜI phần dạy agent / thêm, đọc dữ liệu — "Kiến thức", "Bộ nhớ", "Quy trình"
 * (Quy trình: ai cũng xem, sửa theo quyền riêng của trang). Còn lại chỉ Admin hệ thống: token / bật tắt agent, repo, phát hành,
 * group demo, mức dùng (chi phí).
 */
export const AGENT_TABS: readonly { href: string; label: string; adminOnly: boolean }[] = [
  { href: HUB_PATH, label: "Kiến thức", adminOnly: false },
  { href: MEMORY_PATH, label: "Bộ nhớ", adminOnly: false },
  { href: SETTINGS_PATH, label: "Cài đặt", adminOnly: true },
  { href: WORKFLOW_PATH, label: "Quy trình", adminOnly: false },
  { href: REPOS_PATH, label: "Repo", adminOnly: true },
  { href: RELEASES_PATH, label: "Chờ phát hành", adminOnly: true },
  { href: DEMO_ROUTES_PATH, label: "Group nhận demo", adminOnly: true },
  { href: USAGE_PATH, label: "Mức dùng", adminOnly: true },
];

/** Tab người xem thấy: Admin thấy hết, người khác chỉ tab không khoá. THUẦN. */
export function visibleAgentTabs(isAdmin: boolean): { href: string; label: string }[] {
  return AGENT_TABS.filter((t) => isAdmin || !t.adminOnly).map(({ href, label }) => ({ href, label }));
}

/** Agent "đang chạy" = gọi OS (token) hoặc báo hồ sơ vai trong chừng này phút gần nhất (bộ chạy hỏi việc liên tục khi bật). */
export const RUNNING_WINDOW_MIN = 15;
const MINUTE_MS = 60_000;

// ---------- Agent ----------

/** 1 agent ở cột "Xem theo": bot có token còn hạn + biết vai. */
export interface HubAgentView {
  id: string;
  name: string;
  avatarUrl: string | null;
  role: AgentRoleName;
  /** Nhãn vai hiện trên thẻ (agentRoleLabel) — Agent Sales Admin chạy bộ ketoan nhưng hiện "Sales Admin", không phải "Kế toán". */
  roleLabel: string;
  /** Model của lần báo hồ sơ mới nhất (null = chưa báo). */
  model: string | null;
  /** Model · mức suy nghĩ · trần lượt của từng bản chạy (po, dev-1, dev-2…), theo tên bản chạy; [] = chưa báo hồ sơ. */
  configs: AgentRunConfig[];
  running: boolean;
  /** Lần cuối thấy agent (gọi OS / báo hồ sơ), ISO; null = chưa bao giờ. */
  lastSeenAt: string | null;
  /** Số mục Chờ duyệt agent này sẽ dùng nếu duyệt (dùng chung + của vai). */
  draftCount: number;
}

export interface HubCounts {
  /** Chờ duyệt (mọi phạm vi). */
  draft: number;
  /** Đang dùng. */
  active: number;
  /** Ảnh / tệp gắn vào các mục Đang dùng. */
  files: number;
}

export interface HubOverview {
  agents: HubAgentView[];
  counts: HubCounts;
}

const AVATAR_ROLE_RE = /\/agents\/([a-z0-9-]+)\.svg$/i;
const USERNAME_ROLE_RE = /^agent[-_.]?([a-z0-9]+)/i;

const asRole = (raw: string | null | undefined): AgentRoleName | null => {
  const role = normalizeRole(raw ?? "");
  return (AGENT_ROLES as readonly string[]).includes(role) ? (role as AgentRoleName) : null;
};

/**
 * Vai của 1 bot: theo hồ sơ vai bot báo lên (mới nhất trước) → ảnh đại diện /agents/<vai>.svg → username agent-<vai>. Không đoán được
 * (vd bot trợ lý) → null: bot đó không hiện ở "Xem theo" vì không học kiến thức theo vai.
 */
export function agentRoleOf(bot: { username: string; avatarUrl: string | null }, reportedRoles: readonly string[]): AgentRoleName | null {
  for (const r of reportedRoles) {
    const role = asRole(r);
    if (role) return role;
  }
  return asRole(AVATAR_ROLE_RE.exec(bot.avatarUrl ?? "")?.[1]) ?? asRole(USERNAME_ROLE_RE.exec(bot.username)?.[1]);
}

/** Bot Agent Sales Admin (bộ chạy ketoan với KETOAN_PROFILE=sales — tên bản chạy "salesadmin"). */
export const SALES_ADMIN_USERNAME = "sales-admin-ai";

/**
 * Nhãn vai trên thẻ agent. Agent Sales Admin dùng chung bộ chạy (vai ketoan) với Agent Kế Toán nhưng là bot bán hàng → "Sales Admin"
 * (owner 2026-11-27: "sao lại để Kế toán dưới Sale admin"). THUẦN.
 */
export function agentRoleLabel(role: AgentRoleName, bot: { username: string }, instanceNames: readonly string[]): string {
  if (role === "ketoan" && bot.username === SALES_ADMIN_USERNAME) return "Sales Admin";
  return instanceNames.length > 0 ? instanceRoleLabel(role, instanceNames[0]) : ROLE_LABEL[role];
}

/** Lần thấy gần nhất trong 15 phút → đang chạy. */
export function isAgentRunning(lastSeenAt: Date | string | null, now: Date): boolean {
  if (lastSeenAt === null) return false;
  const at = new Date(lastSeenAt).getTime();
  if (Number.isNaN(at)) return false;
  return now.getTime() - at <= RUNNING_WINDOW_MIN * MINUTE_MS;
}

/** Agent vai `role` dùng mục kiến thức này: mục không ghi vai (dùng chung) hoặc có vai đó. */
export function agentUsesKnowledge(knowledgeRoles: readonly string[], role: AgentRoleName): boolean {
  return roleApplies(knowledgeRoles, role);
}

const latest = (dates: ReadonlyArray<Date | null>): Date | null =>
  dates.reduce<Date | null>((best, d) => (d && (!best || d.getTime() > best.getTime()) ? d : best), null);

export interface HubBotRow {
  id: string;
  name: string;
  username: string;
  avatarUrl: string | null;
  /** lastUsedAt của các token còn hạn. */
  tokenLastUsed: ReadonlyArray<Date | null>;
}

export interface HubProfileRow {
  userId: string;
  agentName: string;
  role: string;
  model: string;
  effort: string | null;
  /** Cột JSON `limits` ({ maxTurns, … }). */
  limits: unknown;
  reportedAt: Date;
}

/** Mỗi bản chạy 1 cấu hình (bản báo mới nhất của tên đó), xếp theo tên bản chạy (dev-2 trước dev-10). `own` đã xếp mới báo trước. */
function instanceConfigs(own: readonly HubProfileRow[]): AgentRunConfig[] {
  const byName = new Map<string, HubProfileRow>();
  for (const p of own) if (!byName.has(p.agentName)) byName.set(p.agentName, p);
  return [...byName.values()].map(toRunConfig).sort((a, b) => a.agentName.localeCompare(b.agentName, "vi", { numeric: true }));
}

/** Bot (đã lọc: có token còn hạn, không khoá) + hồ sơ vai + vai của các mục Chờ duyệt → cột "Xem theo" (theo thứ tự vai, rồi tên). */
export function buildHubAgents(
  bots: readonly HubBotRow[],
  profiles: readonly HubProfileRow[],
  draftRoles: ReadonlyArray<readonly string[]>,
  now: Date,
): HubAgentView[] {
  const order = (role: AgentRoleName) => AGENT_ROLES.indexOf(role);
  return bots
    .flatMap((bot): HubAgentView[] => {
      const own = profiles.filter((p) => p.userId === bot.id).sort((a, b) => b.reportedAt.getTime() - a.reportedAt.getTime());
      const role = agentRoleOf(bot, own.map((p) => p.role));
      if (!role) return [];
      const seen = latest([...bot.tokenLastUsed, own[0]?.reportedAt ?? null]);
      return [
        {
          id: bot.id,
          name: bot.name,
          avatarUrl: bot.avatarUrl,
          role,
          roleLabel: agentRoleLabel(role, bot, own.map((p) => p.agentName)),
          model: own.find((p) => asRole(p.role) === role)?.model ?? null,
          configs: instanceConfigs(own),
          running: isAgentRunning(seen, now),
          lastSeenAt: seen?.toISOString() ?? null,
          draftCount: draftRoles.filter((roles) => agentUsesKnowledge(roles, role)).length,
        },
      ];
    })
    .sort((a, b) => order(a.role) - order(b.role) || a.name.localeCompare(b.name, "vi"));
}

// ---------- Lựa chọn trên URL: bộ lọc kiến thức + ?agent=<id> ----------

type RawParams = Readonly<Record<string, string | string[] | undefined>>;

const ID_RE = /^[a-z0-9]{1,30}$/;

export interface HubSelection {
  filters: TrainingFilters;
  /** Agent đang chọn ở "Xem theo"; null = Tất cả. */
  agent: HubAgentView | null;
}

/**
 * Đọc lựa chọn: ?agent=<id> (agent không còn → bỏ qua); không có agent mà có ?role=dev (link cũ) → agent đầu tiên của vai đó. Có agent →
 * lọc theo vai của agent; không agent nào của vai → vẫn lọc theo vai (link cũ không mất bộ lọc).
 */
export function parseHubSelection(params: RawParams, agents: readonly HubAgentView[]): HubSelection {
  const base = parseTrainingFilters(params);
  const agentId = typeof params.agent === "string" && ID_RE.test(params.agent) ? params.agent : null;
  const agent = (agentId && agents.find((a) => a.id === agentId)) || (base.role && agents.find((a) => a.role === base.role)) || null;
  return { filters: { ...base, role: agent ? agent.role : base.role }, agent };
}

/** Query của trang Kiến thức (bỏ giá trị mặc định). Có agent → ghi ?agent=, vai suy ra từ agent nên không ghi. */
export function hubQuery(filters: TrainingFilters, agentId: string | null): string {
  const rest = new URLSearchParams(trainingFiltersQuery(agentId ? { ...filters, role: null } : filters));
  const params = new URLSearchParams(agentId ? [["agent", agentId]] : []);
  for (const [key, value] of rest) params.append(key, value);
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** Bấm ô tổng quan: xem mọi agent, chỉ 1 trạng thái (số trên ô khớp danh sách). */
export function overviewHref(status: MemoryStatus): string {
  return `${HUB_PATH}${hubQuery({ role: null, kind: null, scope: null, status, q: null }, null)}`;
}

// ---------- Đường dẫn cũ ----------

/** /users/agents/training[?view=roles&role=…|?role=&kind=&scope=&status=&q=] → trang Kiến thức, giữ bộ lọc. */
export function legacyTrainingHref(params: RawParams): string {
  const filters = parseTrainingFilters(params);
  if (typeof params.view === "string" && params.view.trim().toLowerCase() === "roles") {
    return `${HUB_PATH}${hubQuery({ role: filters.role, kind: null, scope: null, status: "ACTIVE", q: null }, null)}`;
  }
  return `${HUB_PATH}${hubQuery(filters, null)}`;
}


