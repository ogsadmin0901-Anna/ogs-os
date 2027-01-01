// node:test — chạy: npx tsx --test src/lib/rbac/project-gate-model.test.ts
// OGS-146 (PERM-05): nhân viên không thấy / không vào 02 Dự án & Công việc, 07 Data Hub, 06 Nhân sự & Phân quyền; CEO / Admin / bot
// không bị chặn; bật quyền cho vai trò khác ở tab Phân quyền là thấy (không ghi cứng tên người).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_ROLE_GRANTS, PERMISSIONS } from "./catalog";
import type { UserGrants } from "./permission-model";
import {
  DATA_HUB_VIEW_PERMISSION,
  HR_VIEW_PERMISSION,
  PROJECTS_VIEW_PERMISSION,
  allowedSpaceTypeWhere,
  blockedSpaceTypesOf,
  canViewHrArea,
  canViewProjectArea,
  deniedRedirectHref,
  isLinkInSpaces,
  isNotificationInSpaces,
  isSpaceTypeBlocked,
  notificationOutsideSpacesWhere,
  notificationLinkOutsideSpacesWhere,
  workItemOutsideSpacesWhere,
  parseDeniedArea,
  withoutDeniedParam,
} from "./project-gate-model";
import { hasPermission } from "./permission-model";
import { MY_WORK_HREF, visibleAppNav } from "@/lib/app-shell/app-nav-model";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

const grants = (keys: readonly string[], extra: Partial<UserGrants> = {}): UserGrants => ({
  isAdmin: false,
  isSystem: false,
  keys: new Set(keys),
  ...extra,
});
const roleGrants = (roleKey: string) => grants(DEFAULT_ROLE_GRANTS[roleKey] ?? []);
const STAFF_ROLES = ["qa", "dev", "sale", "operation", "accountant"] as const;

/** Menu như layout: cổng 02 / 06 / 07 theo cùng luật máy chủ. */
const navOf = (g: UserGrants) =>
  visibleAppNav({
    ceoView: hasPermission(g, "ceo.view"),
    financeView: hasPermission(g, "finance.view"),
    commerceView: hasPermission(g, "commerce.view"),
    companyHubView: hasPermission(g, "companyHub.view"),
    projectsView: blockedSpaceTypesOf(g).length === 0,
    dataHubView: hasPermission(g, DATA_HUB_VIEW_PERMISSION),
    hrView: canViewHrArea(g),
  }).map((i) => i.key);

test("catalog: 3 quyền mới có trong danh mục, CEO được cấp sẵn, vai trò nhân viên không có", () => {
  const keys = PERMISSIONS.map((p) => p.key) as string[];
  for (const k of [PROJECTS_VIEW_PERMISSION, DATA_HUB_VIEW_PERMISSION, HR_VIEW_PERMISSION]) {
    assert.ok(keys.includes(k), k);
    const has = (role: string) => ((DEFAULT_ROLE_GRANTS[role] ?? []) as readonly string[]).includes(k);
    assert.ok(has("ceo"), `ceo ${k}`);
    for (const role of STAFF_ROLES) assert.equal(has(role), false, `${role} ${k}`);
  }
});

test("nhân viên: chặn space loại Dự án (SCRUM / DISCOVERY), không chặn space Khách hàng (CRM); ẩn 02 / 06 / 07", () => {
  for (const role of STAFF_ROLES) {
    const g = roleGrants(role);
    assert.equal(canViewProjectArea(g), false, role);
    assert.deepEqual([...blockedSpaceTypesOf(g)], ["SCRUM", "DISCOVERY"], role);
    assert.equal(isSpaceTypeBlocked(blockedSpaceTypesOf(g), "SCRUM"), true);
    assert.equal(isSpaceTypeBlocked(blockedSpaceTypesOf(g), "CRM"), false);
    const nav = navOf(g);
    for (const hidden of ["projects", "data-hub", "hr"]) assert.equal(nav.includes(hidden as never), false, `${role}: ${nav.join(",")}`);
    // Khách hàng, Chat vẫn còn.
    assert.ok(nav.includes("crm") && nav.includes("chat"), `${role}: ${nav.join(",")}`);
  }
  // Commerce Operations giữ cho vai trò Vận hành (bình luận 11/12).
  assert.ok(navOf(roleGrants("operation")).includes("commerce"));
});

test("CEO, Admin hệ thống: thấy đủ 02 / 06 / 07, không chặn space nào", () => {
  for (const g of [roleGrants("ceo"), grants([], { isAdmin: true })]) {
    assert.equal(canViewProjectArea(g), true);
    assert.deepEqual([...blockedSpaceTypesOf(g)], []);
    assert.equal(canViewHrArea(g), true);
    const nav = navOf(g);
    for (const shown of ["projects", "data-hub", "hr"]) assert.ok(nav.includes(shown as never), nav.join(","));
  }
});

test("bot / tài khoản hệ thống: không bị chặn dù không có quyền nào (G4)", () => {
  const bot = grants([], { isSystem: true });
  assert.equal(canViewProjectArea(bot), true);
  assert.deepEqual([...blockedSpaceTypesOf(bot)], []);
  assert.equal(canViewHrArea(bot), true);
});

test("AC8: vai trò khác được Admin bật quyền ở tab Phân quyền → thấy mục tương ứng", () => {
  const nav = navOf(grants([...(DEFAULT_ROLE_GRANTS.operation ?? []), PROJECTS_VIEW_PERMISSION, DATA_HUB_VIEW_PERMISSION, HR_VIEW_PERMISSION]));
  for (const shown of ["projects", "data-hub", "hr"]) assert.ok(nav.includes(shown as never), nav.join(","));
  // Chỉ bật Xem Dự án → chỉ thấy 02.
  const onlyProjects = navOf(grants([PROJECTS_VIEW_PERMISSION]));
  assert.ok(onlyProjects.includes("projects"));
  assert.equal(onlyProjects.includes("data-hub") || onlyProjects.includes("hr"), false);
  // HR (hr.manage) vào được Nhân sự mà không cần hr.view.
  assert.equal(canViewHrArea(roleGrants("hr")), true);
  assert.equal(canViewHrArea(roleGrants("hr_admin")), true);
});

test("allowedSpaceTypeWhere: không chặn → {} (không thêm điều kiện); chặn → loại bỏ đúng các loại", () => {
  assert.deepEqual(allowedSpaceTypeWhere([]), {});
  assert.deepEqual(allowedSpaceTypeWhere(undefined), {});
  assert.deepEqual(allowedSpaceTypeWhere(["SCRUM", "DISCOVERY"]), { type: { notIn: ["SCRUM", "DISCOVERY"] } });
  assert.equal(isSpaceTypeBlocked(undefined, "SCRUM"), false);
  assert.equal(isSpaceTypeBlocked(["SCRUM"], null), false);
});

test("thông báo Không có quyền: về Trang chủ kèm ?denied=…, đọc lại đúng khu, giá trị lạ bỏ qua, xoá tham số sau khi báo", () => {
  assert.equal(deniedRedirectHref(MY_WORK_HREF, "projects"), "/calendar?view=tasks&denied=projects");
  assert.equal(deniedRedirectHref("/home", "data-hub"), "/home?denied=data-hub");
  assert.equal(parseDeniedArea("projects"), "projects");
  assert.equal(parseDeniedArea("data-hub"), "data-hub");
  assert.equal(parseDeniedArea("hr"), "hr");
  assert.equal(parseDeniedArea("abc"), null);
  assert.equal(parseDeniedArea(null), null);
  assert.equal(withoutDeniedParam("/calendar", "view=tasks&denied=projects"), "/calendar?view=tasks");
  assert.equal(withoutDeniedParam("/calendar", "denied=hr"), "/calendar");
});

test("SQL phát hành: cấp 3 quyền cho vai trò CEO, chạy lại an toàn, không BEGIN / COMMIT, không xoá", () => {
  const sql = read("prisma/sql/2026-12-11-ogs146-projects-datahub-view.sql").replace(/--[^\n]*/g, "");
  for (const k of [PROJECTS_VIEW_PERMISSION, DATA_HUB_VIEW_PERMISSION, HR_VIEW_PERMISSION]) {
    assert.match(sql, new RegExp(`\\('ceo', '${k.replace(".", "\\.")}'\\)`), k);
  }
  assert.equal((sql.match(/ON CONFLICT DO NOTHING/g) ?? []).length, 2);
  assert.doesNotMatch(sql, /\b(BEGIN|COMMIT|DELETE|UPDATE|DROP)\b/i);
  assert.doesNotMatch(sql, /^\\/m);
});

test("máy chủ: cổng dùng chung có kiểm loại space bị chặn; trang chặn chuyển về Trang chủ kèm thông báo", () => {
  const authz = read("src/lib/authz.ts");
  assert.match(authz, /isSpaceTypeBlocked\(session\.user\.blockedSpaceTypes, membership\.spaceType\)/);
  assert.match(read("src/lib/work-item-access.ts"), /allowedSpaceTypeWhere\(session\.user\.blockedSpaceTypes\)/);
  assert.match(read("src/lib/require-auth.ts"), /blockedSpaceTypesOf\(await getUserGrants\(session\.user\.id\)\)/);
  // OGS-257: Hệ thống chỉ CEO V6.3 (không còn theo quyền datahub.view) — kiểm ở data-hub-ceo-model.test.ts.
  assert.match(read("src/lib/data-hub/data-hub-access.ts"), /isSystemCeo\(/);
  assert.match(read("src/app/(dashboard)/spaces/[spaceId]/layout.tsx"), /deniedRedirectHref\(MY_WORK_HREF, "projects"\)/);
  // OGS-257: Hệ thống không chuyển về Trang chủ nữa mà hiện màn Không có quyền tại chỗ.
  assert.match(read("src/app/(dashboard)/data-hub/page.tsx"), /DATA_HUB_DENIED\) forbidden\(\)/);
  assert.match(read("src/app/(dashboard)/layout.tsx"), /<AccessDeniedNotice \/>/);
  // 06 Nhân sự: mọi trang danh sách / sơ đồ / danh mục / phân quyền / thêm / sửa đi qua cổng; hồ sơ người khác cũng chặn.
  for (const rel of ["employees", "org", "catalog", "roles", "employees/new", "employees/[id]/edit"]) {
    assert.match(read(`src/app/(dashboard)/hr/${rel}/page.tsx`), /await requireHrDirectoryPage\(\)/, rel);
  }
  assert.match(read("src/app/(dashboard)/hr/employees/[id]/page.tsx"), /!detail\.isSelf && !\(await canViewHrDirectory\(session\.user\.id\)\)/);
  const hrActions = read("src/actions/hr-employees.ts");
  // listEmployees, exportEmployees, getEmployeeDrawer (OGS-419 — drawer tab Nhân viên).
  assert.equal((hrActions.match(/await requireHrDirectory\(\)/g) ?? []).length, 3);
  assert.doesNotMatch(hrActions, /requireHrViewer/);
});

test("thông báo trỏ vào space bị chặn: nhận đúng link /spaces/<id>, không nhầm space có id dài hơn", () => {
  const ids = ["sp1"];
  assert.equal(isLinkInSpaces("/spaces/sp1", ids), true);
  assert.equal(isLinkInSpaces("/spaces/sp1/backlog?item=w1", ids), true);
  assert.equal(isLinkInSpaces("/spaces/sp1?item=w1", ids), true);
  assert.equal(isLinkInSpaces("/spaces/sp1#c1", ids), true);
  assert.equal(isLinkInSpaces("/spaces/sp10/backlog", ids), false);
  assert.equal(isLinkInSpaces("/spaces/sp2/backlog", ids), false);
  assert.equal(isLinkInSpaces("/goals/g1", ids), false);
  assert.equal(isLinkInSpaces(null, ids), false);
  assert.equal(isLinkInSpaces("/spaces/sp1", []), false);
});

test("điều kiện ẩn thông báo: không chặn gì → không thêm điều kiện; có chặn → giữ thông báo không link, bỏ link vào space bị chặn", () => {
  assert.deepEqual(notificationOutsideSpacesWhere([]), {});
  assert.deepEqual(notificationOutsideSpacesWhere(["sp1"]), {
    AND: [
      {
        OR: [
          { link: null },
          {
            NOT: {
              OR: [
                { link: "/spaces/sp1" },
                { link: { startsWith: "/spaces/sp1/" } },
                { link: { startsWith: "/spaces/sp1?" } },
                { link: { startsWith: "/spaces/sp1#" } },
              ],
            },
          },
        ],
      },
      // OGS-242: link màn việc gọn /my-work/<id> không chứa id space → lọc thêm theo space của việc gắn với thông báo.
      { OR: [{ workItemId: null }, { workItem: { is: { spaceId: { notIn: ["sp1"] } } } }] },
    ],
  });
});

test("OGS-291: 2 phần của điều kiện ẩn thông báo theo space bị chặn khớp điều kiện gộp", () => {
  assert.deepEqual(notificationLinkOutsideSpacesWhere([]), {});
  assert.equal(workItemOutsideSpacesWhere([]), null);
  const full = notificationOutsideSpacesWhere(["sp1"]) as { AND: unknown[] };
  assert.deepEqual(notificationLinkOutsideSpacesWhere(["sp1"]), full.AND[0]);
  assert.deepEqual(workItemOutsideSpacesWhere(["sp1"]), { spaceId: { notIn: ["sp1"] } });
});

test("OGS-242: thông báo link /my-work/<id> của việc nằm trong space bị chặn cũng bị ẩn (popup realtime)", () => {
  const ids = ["sp1"];
  // Việc trong space bị chặn: link không chứa id space nhưng vẫn ẩn theo space của việc.
  assert.equal(isNotificationInSpaces({ link: "/my-work/w1", itemSpaceId: "sp1" }, ids), true);
  // Việc ở space khác: vẫn hiện.
  assert.equal(isNotificationInSpaces({ link: "/my-work/w2", itemSpaceId: "sp2" }, ids), false);
  // Link cũ /spaces/<id> vẫn ẩn như trước (kể cả chưa gắn việc).
  assert.equal(isNotificationInSpaces({ link: "/spaces/sp1/work-items/w1", itemSpaceId: null }, ids), true);
  // Thông báo không gắn việc, không link: hiện.
  assert.equal(isNotificationInSpaces({ link: null }, ids), false);
  // Không chặn gì: không ẩn.
  assert.equal(isNotificationInSpaces({ link: "/my-work/w1", itemSpaceId: "sp1" }, []), false);
});

test("máy chủ (review OGS-146): Lịch có việc Clients, MCP / trợ lý, thông báo, chat đều bỏ khu Dự án bị chặn", () => {
  // Lịch cá nhân: hạn chót + "Việc cần làm" dùng calendarTaskWhere (gồm việc space CRM, trừ Deal).
  const queries = read("src/lib/time-block-queries.ts");
  assert.match(queries, /calendarTaskWhere\(access\), NOT_EPIC, IN_DELIVERY/);
  assert.match(queries, /workItem: taskParentWhere\(access\)/);
  const taskQueries = read("src/lib/time-block-task-queries.ts");
  assert.match(taskQueries, /calendarTaskWhere\(access, filter\.spaceId\)/);
  assert.match(taskQueries, /workItem: taskParentWhere\(access, filter\.spaceId\)/);
  assert.match(read("src/lib/time-block-access.ts"), /\.\.\.calendarTaskScopeWhere\(spaceId\)/);
  // MCP list_spaces + trợ lý.
  assert.match(read("src/lib/agent/tasks.ts"), /members: \{ some: \{ userId: session\.user\.id \} \}, AND: \[allowedSpaceWhere\(session\)\]/);
  assert.match(read("src/lib/agent/brief.ts"), /\{ type: "SCRUM" \}, allowedSpaceWhere\(session\)/);
  // Thông báo: chuông, cột Việc của tôi, số chưa đọc (2 luồng realtime), popup.
  // OGS-180: chuông / trang / API đọc qua notification-server.ts; visibleNotificationWhere nhận cả session.user (blockedSpaceTypes + vai trò).
  // OGS-291: tách 2 phần — theo link (trên notification) + theo space của việc (tìm trước id việc còn xem được).
  assert.match(read("src/lib/notification-visibility.ts"), /notificationLinkOutsideSpacesWhere\(spaceIds\)/);
  assert.match(read("src/lib/notification-visibility.ts"), /combineItemFilters\(\[workItemOutsideSpacesWhere\(spaceIds\), itemWhere\]\)/);
  assert.match(read("src/lib/notification-visibility.ts"), /blockedSpaceIds\(reader\.blockedSpaceTypes\)/);
  assert.match(read("src/actions/notifications.ts"), /listNotifications\(session\.user, /);
  assert.match(read("src/lib/notifications/notification-server.ts"), /await visibleNotificationWhere\(reader\)/);
  assert.match(read("src/lib/my-work-side.ts"), /visibleNotificationWhere\(session\.user\)/);
  assert.match(read("src/app/api/notifications/sse/route.ts"), /visibleNotificationWhere\(reader\)/);
  const sse = read("src/app/api/chat/sse/route.ts");
  assert.match(sse, /\[hiddenSpaceIds\(\), notificationItemWhereFor\(userId, role\)\]/);
  assert.match(sse, /notificationOutsideSpacesWhere\(outside\)/);
  assert.match(sse, /isNotificationInSpaces\(\{ link: row\.link, itemSpaceId: row\.workItem\?\.spaceId \}, await hiddenSpaceIds\(\)\)/);
  assert.match(sse, /\(await hiddenChannelSet\(\)\)\.has\(event\.channelId\)/);
  // Chat: số chưa đọc, đẩy thông báo điện thoại.
  assert.match(read("src/actions/chat.ts"), /blockedProjectChannelIds\(session\.user\.blockedSpaceTypes\)/);
  assert.match(read("src/lib/push/chat-push.ts"), /projectAreaReaders\(msg\.channelId/);
});
