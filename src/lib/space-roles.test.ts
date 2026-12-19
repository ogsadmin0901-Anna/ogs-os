// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/space-roles.test.ts
// Vai trò trong space (docs/SPACE-ROLES.md): catalog quyền, ma trận mặc định, quyết định quyền, chuyển scheme / quyền
// bán hàng cũ sang vai trò (dùng chung với prisma/migrate-space-roles.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ALL_SALES_PERMISSIONS,
  applicableSpacePermissions,
  defaultRolePermissions,
  normalizeRolePermissions,
  OWN_PERMISSION,
  permissionImpliedBy,
  resolveSpacePermission,
  spacePermissionCatalog,
  spacePermissionLabel,
  uniqueSpaceRoleKey,
  withImpliedPermissions,
  type SpacePermission,
} from "./space-permissions";
import {
  buildSpaceMembership,
  decideOwnedAccess,
  decideSpaceAccess,
  effectiveSpacePermissions,
  isOwnedBy,
  resolveAccessLevel,
  spaceDeniedMessage,
  type SpaceActor,
} from "./space-decision";
import {
  builtInRoleSeeds,
  legacyMemberAllowed,
  legacySalesToSpace,
  legacyToSpacePermissions,
  needsInventoryView,
  parseSchemeGrants,
  planMemberRole,
  splitLegacySalesView,
} from "./space-role-legacy";

/** Bộ "Sale" cũ (quyền sales.* toàn app, trước khi tách xem Kho khỏi "sales.view"). */
const SALE_PROFILE = ["sales.view", "sales.orders.manage", "sales.debts.manage", "sales.cash.view", "sales.cash.manage"];
const actor = (membership: SpaceActor["membership"], isAdmin = false): SpaceActor => ({ userId: "u1", spaceId: "s1", isAdmin, membership });
const role = (key: string, permissions: string[]) => ({ id: `r-${key}`, key, name: key, permissions });

// ---------- Catalog ----------

test("catalog: CRM có nhóm CRM + Bán hàng, không có sprint / release / Discovery; Scrum ngược lại", () => {
  const crm = spacePermissionCatalog("CRM").map((g) => g.key);
  const scrum = spacePermissionCatalog("SCRUM").map((g) => g.key);
  assert.deepEqual(crm, ["general", "work", "crm", "sales"]);
  assert.deepEqual(scrum, ["general", "work"]);
  const crmKeys = applicableSpacePermissions("CRM");
  const scrumKeys = applicableSpacePermissions("SCRUM");
  for (const key of ["sprint.manage", "sprint.delete", "release.manage", "release.delete", "issue.decide"]) {
    assert.ok(!crmKeys.includes(key as SpacePermission), key);
    assert.ok(scrumKeys.includes(key as SpacePermission), key);
  }
  // 14 quyền cũ + "sales.orders.manage_own" (2026-10-23) + "sales.accounting" (Hạch toán, 2026-11-03).
  assert.equal(ALL_SALES_PERMISSIONS.length, 16);
  // Xếp lịch cho người khác chỉ có ở Scrum (Calendar); bình luận áp mọi loại space.
  assert.ok(scrumKeys.includes("calendar.manage") && !crmKeys.includes("calendar.manage"));
  for (const key of ["comment.create", "comment.delete"] as const) assert.ok(scrumKeys.includes(key) && crmKeys.includes(key), key);
  assert.ok(crmKeys.includes("customer.activity.delete") && !scrumKeys.includes("customer.activity.delete"));
  assert.ok(ALL_SALES_PERMISSIONS.every((k) => crmKeys.includes(k) && !scrumKeys.includes(k)));
  // DISCOVERY (đã ngừng) dùng bộ Scrum.
  assert.deepEqual(applicableSpacePermissions("DISCOVERY"), scrumKeys);
});

test("normalizeRolePermissions: luôn có space.view, bỏ key lạ / không áp cho loại space, bỏ trùng, theo thứ tự catalog", () => {
  assert.deepEqual(normalizeRolePermissions([], "SCRUM"), ["space.view"]);
  assert.deepEqual(
    normalizeRolePermissions(["issue.delete", "admin_project", "sales.view", "issue.create", "issue.create"], "SCRUM"),
    ["space.view", "issue.create", "issue.delete"],
  );
  assert.deepEqual(normalizeRolePermissions(["sales.view", "sprint.manage"], "CRM"), ["space.view", "sales.view"]);
});

test("ma trận mặc định: Quản lý = mọi quyền trừ Quản trị space (+ Xem hợp đồng & thanh toán khách); Thành viên sửa / xoá CHỈ của mình, không cấu hình; Người xem chỉ xem", () => {
  const all = applicableSpacePermissions("CRM");
  assert.deepEqual(defaultRolePermissions("owner", "CRM"), all);
  // OGS-58: quyền Finance mặc định chỉ Owner (+ vai trò Kế toán, gán bằng SQL cho space cũ).
  // OGS-59: "Xem thông tin hoá đơn khách" — quyền RIÊNG, cùng mặc định với quyền Finance (Owner + Kế toán).
  const ownerOnly = ["space.manage", "customer.finance.view", "customer.billing.view"];
  assert.deepEqual(defaultRolePermissions("manager", "CRM"), all.filter((k) => !ownerOnly.includes(k)));
  for (const key of ["customer.finance.view", "customer.billing.view"] as const) {
    assert.ok(all.includes(key), key);
    assert.ok(!applicableSpacePermissions("SCRUM").includes(key), key);
    for (const role of ["member", "viewer"] as const) assert.ok(!defaultRolePermissions(role, "CRM").includes(key), `${role} ${key}`);
  }
  // Quản lý có cả cặp "của mình" lẫn "của người khác".
  for (const key of ["issue.edit", "issue.edit_own", "issue.delete", "issue.delete_own"] as const) {
    assert.ok(defaultRolePermissions("manager", "SCRUM").includes(key), key);
  }
  const member = defaultRolePermissions("member", "SCRUM");
  assert.deepEqual(member, [
    "space.view",
    "issue.create",
    "issue.edit_own",
    "issue.delete_own",
    "issue.decide",
    "comment.create",
    "sprint.manage",
    "release.manage",
    "sheet.manage",
  ]);
  for (const key of ["issue.edit", "issue.delete", "comment.delete", "calendar.manage"]) assert.ok(!member.includes(key as SpacePermission), key);
  const crmMember = defaultRolePermissions("member", "CRM");
  const sellerOwn = SALE_PROFILE.map((k) => (k === "sales.orders.manage" ? "sales.orders.manage_own" : k));
  for (const key of ["customer.create", "customer.edit_own", "customer.delete_own", "issue.edit_own", "issue.delete_own", ...sellerOwn, "sales.inventory.view"]) {
    assert.ok(crmMember.includes(key as SpacePermission), key);
  }
  for (const key of [
    "customer.edit",
    "sales.orders.manage",
    "issue.edit",
    "customer.delete",
    "customer.activity.delete",
    "customer.export",
    "pipeline.manage",
    "issue.delete",
    "space.manage",
    "sales.cost.view",
    "sales.cash.expense",
    "sales.settings",
    "sales.inventory.manage",
  ]) {
    assert.ok(!crmMember.includes(key as SpacePermission), key);
  }
  assert.deepEqual(defaultRolePermissions("viewer", "SCRUM"), ["space.view"]);
  assert.deepEqual(defaultRolePermissions("viewer", "CRM"), ["space.view", "sales.view", "sales.inventory.view"]);
});

test("catalog: xem Kho là quyền riêng, đứng ngay trước quản lý kho; sales.view chỉ còn đơn hàng + công nợ", () => {
  const sales = spacePermissionCatalog("CRM").find((g) => g.key === "sales")?.permissions.map((p) => p.key) ?? [];
  const at = sales.indexOf("sales.inventory.view");
  assert.ok(at >= 0, "có sales.inventory.view");
  assert.equal(sales[at + 1], "sales.inventory.manage");
  assert.equal(spacePermissionLabel("sales.inventory.view"), "Xem kho hàng (thấy tab Kho)");
  assert.equal(spacePermissionLabel("sales.view"), "Xem đơn hàng, công nợ (thấy tab)");
  assert.ok(!applicableSpacePermissions("SCRUM").includes("sales.inventory.view"), "chỉ space CRM");
});

test("quyền ngầm bình luận: tạo / sửa việc ⇒ viết bình luận; Quản trị space ⇒ xoá bình luận người khác", () => {
  // "Sửa việc của người khác" ⇒ "Sửa việc của mình" ⇒ bình luận.
  assert.deepEqual(withImpliedPermissions(["space.view", "issue.edit"]), ["space.view", "issue.edit_own", "issue.edit", "comment.create"]);
  assert.deepEqual(withImpliedPermissions(["space.view", "issue.edit_own"]), ["space.view", "issue.edit_own", "comment.create"]);
  assert.deepEqual(withImpliedPermissions(["space.view", "space.manage"]), ["space.view", "space.manage", "comment.delete"]);
  // CRM: sửa khách hàng (của mình / của người khác) ⇒ bình luận khách hàng.
  assert.deepEqual(withImpliedPermissions(["space.view", "customer.edit"]), ["space.view", "comment.create", "customer.edit_own", "customer.edit"]);
  assert.deepEqual(withImpliedPermissions(["space.view", "customer.edit_own"]), ["space.view", "comment.create", "customer.edit_own"]);
  // Người xem thuần: không tự có quyền bình luận (Owner tick riêng nếu muốn).
  assert.deepEqual(withImpliedPermissions(["space.view"]), ["space.view"]);
});

test("quyền ngầm: quản lý / điều chỉnh kho ⇒ xem kho; không ghi vào ma trận lưu", () => {
  assert.deepEqual(permissionImpliedBy("sales.inventory.view"), ["sales.inventory.manage", "sales.inventory.adjust"]);
  assert.deepEqual(permissionImpliedBy("sales.view"), []);
  assert.deepEqual(permissionImpliedBy("nope"), []);
  assert.deepEqual(withImpliedPermissions(["space.view", "sales.inventory.adjust"]), ["space.view", "sales.inventory.view", "sales.inventory.adjust"]);
  assert.deepEqual(withImpliedPermissions(["sales.inventory.manage", "space.view"]), ["space.view", "sales.inventory.view", "sales.inventory.manage"]);
  assert.deepEqual(withImpliedPermissions(["space.view", "sales.view", "sales.cash.view"]), ["space.view", "sales.view", "sales.cash.view"]);
  // Ma trận LƯU giữ đúng ô người dùng tick (quyền ngầm chỉ tính lúc kiểm quyền).
  assert.deepEqual(normalizeRolePermissions(["sales.inventory.manage"], "CRM"), ["space.view", "sales.inventory.manage"]);

  const keeper = buildSpaceMembership("MEMBER", "CRM", role("thu-kho", ["sales.inventory.manage"]));
  assert.ok(keeper.permissions.has("sales.inventory.view"), "thủ kho xem được Kho");
  assert.equal(decideSpaceAccess(actor(keeper), "sales.inventory.view"), true);
  assert.deepEqual(effectiveSpacePermissions(actor(keeper), "CRM"), ["space.view", "sales.inventory.view", "sales.inventory.manage"]);
  const adjuster = buildSpaceMembership("MEMBER", "CRM", role("dieu-chinh", ["sales.inventory.adjust"]));
  assert.ok(adjuster.permissions.has("sales.inventory.view"));
  // Kế toán: sales.view + thu chi, KHÔNG xem kho.
  const accountant = buildSpaceMembership("MEMBER", "CRM", role("ke-toan", ["sales.view", "sales.cash.view", "sales.cash.manage"]));
  assert.equal(accountant.permissions.has("sales.inventory.view"), false);
  assert.equal(decideSpaceAccess(actor(accountant), "sales.inventory.view"), false);
  // Space Scrum: không có quyền kho nào.
  assert.equal(buildSpaceMembership("MEMBER", "SCRUM", role("x", ["sales.inventory.manage"])).permissions.has("sales.inventory.view"), false);
});

test("tách sales.view (dữ liệu cũ): có sales.view mà thiếu xem kho → thêm sales.inventory.view; idempotent", () => {
  assert.equal(needsInventoryView(["space.view", "sales.view"]), true);
  assert.equal(needsInventoryView(["sales.view", "sales.inventory.view"]), false);
  assert.equal(needsInventoryView(["space.view", "sales.cash.view"]), false);
  const once = splitLegacySalesView(["space.view", "sales.view"]);
  assert.deepEqual(once, ["space.view", "sales.view", "sales.inventory.view"]);
  assert.deepEqual(splitLegacySalesView(once), once);
  assert.deepEqual(splitLegacySalesView(["sales.cash.view"]), ["sales.cash.view"]);
  // Quyền sales.* toàn app (kiểu cũ) có sales.view → vai trò chuyển sang vẫn xem được Kho.
  const grants = parseSchemeGrants([]);
  const plan = planMemberRole("CRM", grants, defaultRolePermissions("member", "CRM"), {
    userId: "u1",
    enumRole: "MEMBER",
    isAdmin: false,
    globalSales: ["sales.view", "sales.cost.view"],
  });
  assert.equal(plan.kind, "custom");
  if (plan.kind === "custom") assert.deepEqual(plan.permissions.filter((k) => k.startsWith("sales.")), ["sales.view", "sales.cost.view", "sales.inventory.view"]);
});

test("resolveSpacePermission: mức cũ + key scheme cũ ánh xạ sang key mới; chuỗi lạ → space.manage", () => {
  assert.equal(resolveSpacePermission("read"), "space.view");
  assert.equal(resolveSpacePermission("create"), "issue.create");
  assert.equal(resolveSpacePermission("edit"), "issue.edit");
  assert.equal(resolveSpacePermission("delete"), "issue.delete");
  assert.equal(resolveSpacePermission("manage"), "space.manage");
  assert.equal(resolveSpacePermission("edit_issue"), "issue.edit");
  assert.equal(resolveSpacePermission("delete_customer"), "customer.delete");
  assert.equal(resolveSpacePermission("sprint.delete"), "sprint.delete");
  assert.equal(resolveSpacePermission("admin_project"), "space.manage");
  assert.equal(resolveSpacePermission("__proto__"), "space.manage");
  assert.equal(resolveSpacePermission({ toString: () => "read" }), "space.manage");
  assert.deepEqual(resolveAccessLevel("delete_issue"), { kind: "permission", key: "issue.delete", action: "delete" });
  assert.deepEqual(resolveAccessLevel("sprint.manage"), { kind: "permission", key: "sprint.manage", action: null });
  assert.deepEqual(resolveAccessLevel("read"), { kind: "read" });
  assert.deepEqual(resolveAccessLevel("nope" as never), { kind: "manage" });
});

test("spaceDeniedMessage: giữ câu cũ cho create / edit / delete / manage / khách hàng", () => {
  assert.equal(spaceDeniedMessage("edit"), "Bạn không có quyền sửa trong space này");
  assert.equal(spaceDeniedMessage("delete"), "Bạn không có quyền xoá trong space này");
  assert.equal(spaceDeniedMessage("sprint.delete"), "Bạn không có quyền xoá trong space này");
  assert.equal(spaceDeniedMessage("manage"), "Thao tác này cần quyền “Quản trị space” (Owner hoặc vai trò được cấp)");
  assert.equal(spaceDeniedMessage("delete_customer"), "Bạn không có quyền xoá khách hàng trong space này");
  assert.match(spaceDeniedMessage("sales.cost.view"), /Xem giá vốn, lãi gộp/);
});

test("uniqueSpaceRoleKey: slug không dấu, tránh key dựng sẵn và key đã có", () => {
  assert.equal(uniqueSpaceRoleKey("Kế toán", new Set()), "ke-toan");
  assert.equal(uniqueSpaceRoleKey("Thủ kho", new Set(["thu-kho"])), "thu-kho-2");
  assert.equal(uniqueSpaceRoleKey("Owner", new Set()), "owner-2");
  assert.equal(uniqueSpaceRoleKey("Đội !!!", new Set()), "doi");
  assert.equal(uniqueSpaceRoleKey("!!!", new Set()), "vai-tro");
});

// ---------- Quyết định ----------

test("decideSpaceAccess: ADMIN được hết, người ngoài không được gì, mọi thành viên xem được, Owner được hết", () => {
  const viewer = buildSpaceMembership("MEMBER", "SCRUM", role("viewer", ["space.view"]));
  assert.equal(decideSpaceAccess(actor(null, true), "space.manage"), true);
  assert.equal(decideSpaceAccess(actor(null), "read"), false);
  assert.equal(decideSpaceAccess(actor(viewer), "read"), true);
  assert.equal(decideSpaceAccess(actor(viewer), "edit"), false);
  // Owner: ma trận lưu trong DB bị bỏ qua (luôn mọi quyền).
  const owner = buildSpaceMembership("OWNER", "SCRUM", role("owner", []));
  assert.equal(owner.isOwner, true);
  for (const level of ["manage", "delete", "sprint.delete", "issue.decide"] as const) assert.equal(decideSpaceAccess(actor(owner), level), true);
});

test("decideSpaceAccess: Finance chỉ đọc hồ sơ khách (OGS-174) — tắt mọi quyền ghi customer.*, kể cả Owner / ADMIN; quyền xem giữ", () => {
  const owner = buildSpaceMembership("OWNER", "CRM", role("owner", []));
  const member = buildSpaceMembership("MEMBER", "CRM", role("m", ["customer.create", "customer.edit", "customer.delete", "customer.export", "issue.create"]));
  for (const m of [owner, member]) {
    const fin: SpaceActor = { ...actor(m), customerReadOnly: true };
    for (const key of ["customer.create", "customer.edit", "customer.edit_own", "customer.delete", "customer.delete_own"]) {
      assert.equal(decideSpaceAccess(fin, key as SpacePermission), false, key);
    }
    assert.equal(decideSpaceAccess(fin, "customer.export"), true);
    assert.equal(decideSpaceAccess(fin, "issue.create"), true);
    assert.equal(decideSpaceAccess(fin, "read"), true);
    assert.equal(effectiveSpacePermissions(fin, "CRM").includes("customer.create"), false);
    assert.equal(decideSpaceAccess(actor(m), "customer.create"), true);
  }
  assert.equal(decideSpaceAccess({ ...actor(null, true), customerReadOnly: true }, "customer.create"), false);
  assert.equal(decideSpaceAccess({ ...actor(null, true), customerReadOnly: true }, "manage"), true);
});

test("decideSpaceAccess: theo ma trận vai trò (vai trò tuỳ chỉnh, key cũ ánh xạ đúng)", () => {
  const accountant = buildSpaceMembership("MEMBER", "CRM", role("ke-toan", ["sales.view", "sales.cash.view", "sales.cash.cancel", "customer.edit"]));
  assert.equal(decideSpaceAccess(actor(accountant), "sales.cash.cancel"), true);
  assert.equal(decideSpaceAccess(actor(accountant), "edit_customer"), true);
  assert.equal(decideSpaceAccess(actor(accountant), "create_customer"), false);
  assert.equal(decideSpaceAccess(actor(accountant), "create"), false);
  assert.equal(decideSpaceAccess(actor(accountant), "manage"), false);
  // Key lạ lúc chạy = space.manage → không được.
  assert.equal(decideSpaceAccess(actor(accountant), "admin_project" as never), false);
  // comment.create là quyền ngầm của customer.edit (bình luận khách hàng).
  assert.deepEqual(effectiveSpacePermissions(actor(accountant), "CRM"), [
    "space.view",
    "comment.create",
    "customer.edit_own",
    "customer.edit",
    "sales.view",
    "sales.cash.view",
    "sales.cash.cancel",
  ]);
  assert.deepEqual(effectiveSpacePermissions(actor(null, true), "SCRUM"), applicableSpacePermissions("SCRUM"));
  assert.deepEqual(effectiveSpacePermissions(actor(null), "SCRUM"), []);
});

test("buildSpaceMembership: chưa có dòng vai trò → theo enum với ma trận mặc định (giữ chính sách cũ)", () => {
  const member = buildSpaceMembership("MEMBER", "SCRUM", null);
  assert.equal(member.roleKey, "member");
  assert.equal(member.roleId, null);
  assert.equal(member.roleName, "Thành viên");
  assert.equal(decideSpaceAccess(actor(member), "create"), true);
  // Mức space "edit" / "delete" = "của người khác": Thành viên mặc định không có; có cặp "của mình".
  assert.equal(decideSpaceAccess(actor(member), "edit"), false);
  assert.equal(decideSpaceAccess(actor(member), "delete"), false);
  assert.equal(decideSpaceAccess(actor(member), "issue.edit_own"), true);
  assert.equal(decideSpaceAccess(actor(member), "issue.delete_own"), true);
  assert.equal(decideSpaceAccess(actor(member), "manage"), false);
  assert.equal(decideSpaceAccess(actor(member), "sprint.manage"), true);
  assert.equal(decideSpaceAccess(actor(member), "sprint.delete"), false);
  const owner = buildSpaceMembership("OWNER", "CRM", null);
  assert.equal(owner.isOwner, true);
  assert.equal(owner.permissions.size, applicableSpacePermissions("CRM").length);
  // Key DB cũ / không áp cho loại space bị bỏ khi đọc.
  const stale = buildSpaceMembership("MEMBER", "CRM", role("x", ["sprint.manage", "create_issue", "sales.view"]));
  assert.deepEqual([...stale.permissions], ["space.view", "sales.view"]);
});

// ---------- Chuyển dữ liệu cũ ----------

test("parseSchemeGrants: gộp nhiều scheme, bỏ JSON hỏng, nhận chuỗi đơn, role: không phân biệt hoa thường", () => {
  const grants = parseSchemeGrants([
    "{bad json",
    JSON.stringify({ delete_issue: "ROLE:Member", other_key: ["role:member"] }),
    JSON.stringify({ delete_issue: ["user:abc"], edit_issue: [] }),
    JSON.stringify(["not", "object"]),
  ]);
  assert.deepEqual([...(grants.get("delete_issue") ?? [])].sort(), ["role:member", "user:abc"]);
  assert.deepEqual([...(grants.get("edit_issue") ?? [])], []);
  assert.equal(grants.has("create_issue"), false);
});

test("legacyMemberAllowed + legacyToSpacePermissions: mặc định cũ = create / edit, scheme liệt kê thì theo scheme", () => {
  const none = parseSchemeGrants([]);
  assert.deepEqual([...legacyMemberAllowed(none)].sort(), ["create_customer", "create_issue", "edit_customer", "edit_issue"]);
  const editOwnerOnly = parseSchemeGrants([JSON.stringify({ edit_issue: ["role:owner"], delete_issue: ["user:u9"] })]);
  assert.equal(legacyMemberAllowed(editOwnerOnly).has("edit_issue"), false);
  assert.equal(legacyMemberAllowed(editOwnerOnly, "u9").has("delete_issue"), true);
  assert.equal(legacyMemberAllowed(editOwnerOnly, "u1").has("delete_issue"), false);
  // Quyền gộp (tạo + sửa) chỉ bật khi đủ cả hai key cũ → không ai được thêm quyền.
  assert.deepEqual(legacyToSpacePermissions(new Set(["create_issue"])), ["issue.create"]);
  // "edit_issue" cũ ⇒ sửa + xoá việc CỦA MÌNH (Thành viên 2026-10-23), không phải "Sửa việc của người khác".
  assert.deepEqual(legacyToSpacePermissions(new Set(["create_issue", "edit_issue"])), [
    "issue.create",
    "issue.edit_own",
    "issue.delete_own",
    "issue.decide",
    "sprint.manage",
    "release.manage",
    "sheet.manage",
  ]);
  assert.deepEqual(legacyToSpacePermissions(new Set(["delete_issue"])), ["issue.delete", "sprint.delete", "release.delete", "sheet.delete"]);
  assert.deepEqual(legacyToSpacePermissions(new Set(["create_customer", "edit_customer"])), ["customer.create", "customer.edit_own", "customer.delete_own"]);
});

test("builtInRoleSeeds: scheme như mặc định (APP trên dev) → Thành viên = mặc định; scheme khoá edit → Thành viên mất quyền sửa", () => {
  const app = builtInRoleSeeds("SCRUM", [JSON.stringify({ create_issue: ["role:owner", "role:member"], delete_issue: ["role:owner"] })]);
  assert.deepEqual(app.map((r) => r.key), ["owner", "manager", "member", "viewer"]);
  assert.deepEqual(app.find((r) => r.key === "member")?.permissions, defaultRolePermissions("member", "SCRUM"));
  // Space MỚI (không scheme — ensureSpaceRoles): Thành viên = đúng mặc định, KHÔNG có quyền "của người khác".
  for (const type of ["SCRUM", "CRM"] as const) {
    const member = builtInRoleSeeds(type).find((r) => r.key === "member")!.permissions;
    assert.deepEqual(member, defaultRolePermissions("member", type), type);
    for (const key of ["issue.edit", "issue.delete", "customer.edit", "customer.delete", "sales.orders.manage"] as const) {
      assert.ok(!member.includes(key), `${type}: ${key}`);
    }
  }
  const locked = builtInRoleSeeds("SCRUM", [JSON.stringify({ edit_issue: ["role:owner"] })]).find((r) => r.key === "member");
  assert.deepEqual(locked?.permissions, ["space.view", "issue.create", "comment.create"]);
  const crm = builtInRoleSeeds("CRM", [JSON.stringify({ delete_customer: ["role:member"] })]).find((r) => r.key === "member");
  assert.ok(crm?.permissions.includes("customer.delete"));
  assert.ok(crm?.permissions.includes("sales.view"), "phần Bán hàng giữ mặc định");
});

test("legacySalesToSpace: bộ người bán cũ ⇒ đơn hàng của mình; có quyền quản lý bán hàng ⇒ giữ mọi đơn", () => {
  assert.deepEqual(legacySalesToSpace(SALE_PROFILE), [
    "sales.view",
    "sales.orders.manage_own",
    "sales.debts.manage",
    "sales.cash.view",
    "sales.cash.manage",
    "sales.inventory.view",
  ]);
  assert.deepEqual(legacySalesToSpace(["sales.orders.manage", "goals.view"]), ["sales.orders.manage_own"]);
  assert.deepEqual(legacySalesToSpace(["sales.orders.manage", "sales.orders.cancel"]), ["sales.orders.manage", "sales.orders.cancel"]);
  assert.deepEqual(legacySalesToSpace([]), []);
});

test("planMemberRole: giữ đúng quyền hiệu lực — Owner, admin, bộ Sale, không bán hàng, đủ quyền, grant user:<id>", () => {
  const grants = parseSchemeGrants([]);
  const crmMember = defaultRolePermissions("member", "CRM");
  const base = { userId: "u1", enumRole: "MEMBER" as const, isAdmin: false, globalSales: [] as string[] };
  assert.deepEqual(planMemberRole("CRM", grants, crmMember, { ...base, enumRole: "OWNER" }), { kind: "owner" });
  assert.deepEqual(planMemberRole("CRM", grants, crmMember, { ...base, isAdmin: true }), { kind: "member" });
  assert.deepEqual(planMemberRole("CRM", grants, crmMember, { ...base, globalSales: [...SALE_PROFILE].reverse() }), { kind: "member" });

  const noSales = planMemberRole("CRM", grants, crmMember, base);
  assert.equal(noSales.kind, "custom");
  if (noSales.kind === "custom") {
    assert.equal(noSales.salesChanged, true);
    assert.equal(noSales.workChanged, false);
    assert.ok(!noSales.permissions.some((k) => k.startsWith("sales.")));
    assert.ok(noSales.permissions.includes("customer.create"));
  }
  const allSales = planMemberRole("CRM", grants, crmMember, { ...base, globalSales: [...ALL_SALES_PERMISSIONS, "goals.view"] });
  assert.equal(allSales.kind, "custom");
  if (allSales.kind === "custom") assert.deepEqual(allSales.permissions.filter((k) => k.startsWith("sales.")), [...ALL_SALES_PERMISSIONS]);

  // Space Scrum: quyền bán hàng toàn app không liên quan → Thành viên.
  assert.deepEqual(planMemberRole("SCRUM", grants, defaultRolePermissions("member", "SCRUM"), { ...base, globalSales: SALE_PROFILE }), { kind: "member" });

  // Grant riêng user:<id> trong scheme cũ → vai trò tuỳ chỉnh có thêm quyền xoá.
  const userGrant = parseSchemeGrants([JSON.stringify({ delete_issue: ["role:owner", "user:u1"] })]);
  const scrumMember = builtInRoleSeeds("SCRUM", [JSON.stringify({ delete_issue: ["role:owner", "user:u1"] })]).find((r) => r.key === "member")!.permissions;
  const plan = planMemberRole("SCRUM", userGrant, scrumMember, base);
  assert.equal(plan.kind, "custom");
  if (plan.kind === "custom") {
    assert.equal(plan.workChanged, true);
    assert.ok(plan.permissions.includes("issue.delete") && plan.permissions.includes("sprint.delete"));
  }
  assert.deepEqual(planMemberRole("SCRUM", userGrant, scrumMember, { ...base, userId: "u2" }), { kind: "member" });
});

// ---------- "Của mình" / "của người khác" (2026-10-23) ----------

test("OWN_PERMISSION + quyền ngầm: quyền 'của người khác' kéo theo quyền 'của mình'", () => {
  assert.deepEqual(OWN_PERMISSION, {
    "issue.edit": "issue.edit_own",
    "issue.delete": "issue.delete_own",
    "customer.edit": "customer.edit_own",
    "customer.delete": "customer.delete_own",
    "sales.orders.manage": "sales.orders.manage_own",
  });
  for (const [all, own] of Object.entries(OWN_PERMISSION)) {
    assert.deepEqual(permissionImpliedBy(own), [all], own);
    assert.ok(withImpliedPermissions([all as SpacePermission]).includes(own as SpacePermission), all);
  }
  // Ngược lại thì không: "của mình" không kéo theo "của người khác".
  assert.ok(!withImpliedPermissions(["issue.edit_own"]).includes("issue.edit"));
  assert.ok(!withImpliedPermissions(["issue.delete_own"]).includes("issue.delete"));
  // Vai trò tuỳ chỉnh cũ chỉ tick "issue.edit" / "issue.delete" vẫn sửa / xoá được việc của mình.
  const legacyCustom = buildSpaceMembership("MEMBER", "SCRUM", role("qa", ["issue.edit", "issue.delete"]));
  for (const key of ["issue.edit_own", "issue.delete_own", "comment.create"] as const) assert.ok(legacyCustom.permissions.has(key), key);
});

test("isOwnedBy: khớp người tạo / được giao / phụ trách, bỏ qua null / undefined / rỗng", () => {
  assert.equal(isOwnedBy("u1", "u2", "u1"), true);
  assert.equal(isOwnedBy("u1", null, undefined, "u1"), true);
  assert.equal(isOwnedBy("u1", "u2", null, undefined), false);
  assert.equal(isOwnedBy("u1"), false);
  assert.equal(isOwnedBy("", "", null), false);
});

test("decideOwnedAccess: Thành viên sửa / xoá việc CỦA MÌNH, không của người khác; Quản lý / Owner / ADMIN mọi việc", () => {
  const member = actor(buildSpaceMembership("MEMBER", "SCRUM", null));
  for (const level of ["edit", "delete", "issue.edit", "issue.delete", "edit_issue", "delete_issue"] as const) {
    assert.equal(decideOwnedAccess(member, level, true), true, `member own ${level}`);
    assert.equal(decideOwnedAccess(member, level, false), false, `member others ${level}`);
  }
  const manager = actor(buildSpaceMembership("MEMBER", "SCRUM", role("manager", defaultRolePermissions("manager", "SCRUM"))));
  const owner = actor(buildSpaceMembership("OWNER", "SCRUM", role("owner", [])));
  const admin = actor(null, true);
  for (const who of [manager, owner, admin]) {
    for (const isOwn of [true, false]) {
      assert.equal(decideOwnedAccess(who, "edit", isOwn), true);
      assert.equal(decideOwnedAccess(who, "delete", isOwn), true);
    }
  }
  // Người xem / người ngoài: không gì, kể cả việc của mình.
  const viewer = actor(buildSpaceMembership("MEMBER", "SCRUM", role("viewer", ["space.view"])));
  assert.equal(decideOwnedAccess(viewer, "edit", true), false);
  assert.equal(decideOwnedAccess(actor(null), "edit", true), false);
  // Chỉ có "sửa của mình", không có "xoá của mình" → xoá bị chặn kể cả việc của mình.
  const editorOnly = actor(buildSpaceMembership("MEMBER", "SCRUM", role("editor", ["issue.edit_own"])));
  assert.equal(decideOwnedAccess(editorOnly, "edit", true), true);
  assert.equal(decideOwnedAccess(editorOnly, "delete", true), false);
  // Key không có cặp "của mình" → như decideSpaceAccess (isOwn không mở rộng quyền).
  assert.equal(decideOwnedAccess(member, "sprint.delete", true), false);
  assert.equal(decideOwnedAccess(member, "sprint.manage", false), true);
  assert.equal(decideOwnedAccess(member, "manage", true), false);
});

test("decideOwnedAccess: CRM — khách hàng / đơn hàng của mình", () => {
  const member = actor(buildSpaceMembership("MEMBER", "CRM", null));
  assert.equal(decideOwnedAccess(member, "customer.edit", true), true);
  assert.equal(decideOwnedAccess(member, "edit_customer", false), false);
  assert.equal(decideOwnedAccess(member, "customer.delete", true), true);
  assert.equal(decideOwnedAccess(member, "customer.delete", false), false);
  assert.equal(decideOwnedAccess(member, "sales.orders.manage", true), true);
  assert.equal(decideOwnedAccess(member, "sales.orders.manage", false), false);
  const manager = actor(buildSpaceMembership("MEMBER", "CRM", role("manager", defaultRolePermissions("manager", "CRM"))));
  assert.equal(decideOwnedAccess(manager, "sales.orders.manage", false), true);
  assert.equal(decideOwnedAccess(manager, "customer.delete", false), true);
});
