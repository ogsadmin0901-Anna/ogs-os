import { test } from "node:test";
import assert from "node:assert/strict";
import { seedCommerce } from "./commerce-seed";
import { DEFAULT_ROLE_GRANTS } from "../rbac/catalog";

// Nạp quyền Commerce (OGS-80 mục 8): cấp cho CEO / Operation 1 lần khi chưa vai trò nào có quyền Commerce; không đè /roles.

interface Grant {
  roleId: string;
  permissionId: string;
}

function fakeDb(initial: { roles?: { key: string; isSystem: boolean }[]; grants?: Grant[]; deletedKeys?: string[] } = {}) {
  const perms = new Map<string, string>();
  const roles = new Map((initial.roles ?? []).map((r) => [r.key, { id: `role-${r.key}`, isSystem: r.isSystem }]));
  const grants: Grant[] = [...(initial.grants ?? [])];
  const db = {
    permission: {
      upsert: async ({ where }: { where: { key: string } }) => {
        if (!perms.has(where.key)) perms.set(where.key, `perm-${where.key}`);
        return { id: perms.get(where.key)! };
      },
    },
    role: {
      findUnique: async ({ where }: { where: { key: string } }) => roles.get(where.key) ?? null,
      upsert: async ({ where }: { where: { key: string } }) => {
        if (!roles.has(where.key)) roles.set(where.key, { id: `role-${where.key}`, isSystem: true });
        return roles.get(where.key)!;
      },
    },
    // OGS-127: nhật ký xoá role — key Admin đã xoá thì seed không tạo lại.
    roleChangeLog: {
      count: async ({ where }: { where: { roleKey: string; field: string } }) =>
        where.field === "delete" && (initial.deletedKeys ?? []).includes(where.roleKey) ? 1 : 0,
    },
    rolePermission: {
      count: async ({ where }: { where: { permissionId: { in: string[] } } }) => grants.filter((g) => where.permissionId.in.includes(g.permissionId)).length,
      createMany: async ({ data }: { data: Grant[] }) => {
        for (const g of data) if (!grants.some((x) => x.roleId === g.roleId && x.permissionId === g.permissionId)) grants.push(g);
        return { count: data.length };
      },
    },
  };
  return { db: db as unknown as Parameters<typeof seedCommerce>[0], perms, roles, grants };
}

test("quyền mặc định của CEO / Operation có commerce.view + commerce.manage", () => {
  for (const r of ["ceo", "operation"]) {
    assert.ok(DEFAULT_ROLE_GRANTS[r].includes("commerce.view"), r);
    assert.ok(DEFAULT_ROLE_GRANTS[r].includes("commerce.manage"), r);
  }
});

test("lần đầu: tạo 2 quyền, cấp cho CEO + Operation (tạo vai trò nếu thiếu); chạy lại không trùng", async () => {
  const f = fakeDb({ roles: [{ key: "operation", isSystem: true }] });
  await seedCommerce(f.db);
  assert.deepEqual([...f.perms.keys()].sort(), ["commerce.manage", "commerce.view"]);
  assert.ok(f.roles.has("ceo"));
  assert.equal(f.grants.length, 4);
  await seedCommerce(f.db);
  assert.equal(f.grants.length, 4);
});

test("đã có vai trò mang quyền Commerce (admin đã cấu hình) → không cấp thêm", async () => {
  const f = fakeDb({ roles: [{ key: "ceo", isSystem: true }], grants: [{ roleId: "role-x", permissionId: "perm-commerce.view" }] });
  await seedCommerce(f.db);
  assert.equal(f.grants.length, 1);
});

test("vai trò tự tạo trùng key (không phải hệ thống) → không tự cấp", async () => {
  const f = fakeDb({ roles: [{ key: "ceo", isSystem: false }, { key: "operation", isSystem: true }] });
  await seedCommerce(f.db);
  assert.deepEqual(f.grants.map((g) => g.roleId).sort(), ["role-operation", "role-operation"]);
});

test("OGS-127: vai trò CEO Admin đã xoá → không tạo lại, chỉ cấp cho Operation", async () => {
  const f = fakeDb({ roles: [{ key: "operation", isSystem: true }], deletedKeys: ["ceo"] });
  await seedCommerce(f.db);
  assert.equal(f.roles.has("ceo"), false);
  assert.deepEqual(f.grants.map((g) => g.roleId).sort(), ["role-operation", "role-operation"]);
});

test("OGS-127: role gắn loại tài khoản (Operation) bị xoá vẫn được tạo lại", async () => {
  const f = fakeDb({ deletedKeys: ["operation"] });
  await seedCommerce(f.db);
  assert.ok(f.roles.has("operation"));
});
