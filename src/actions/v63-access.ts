"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { assertId } from "@/lib/ids";
import { requirePermission } from "@/lib/rbac/require";
import * as core from "@/lib/rbac/v63-admin";

// Server action đổi vai trò V6.3, team, quyền riêng, team (OGS-166) — người làm cần "roles.manage" (cùng quyền gán vai trò ở /roles;
// Admin qua bypass). Mỗi thay đổi ghi audit_log (src/lib/rbac/v63-admin.ts). Màn gán ở trang Users thuộc OGS-168.

function done() {
  revalidatePath("/users");
  revalidatePath("/roles");
}

export async function setUserV63Role(userId: string, role: string | null) {
  const session = await requirePermission("roles.manage");
  const result = await core.setV63Role(db, { actorId: session.user.id, userId: assertId(userId, "Mã user"), role });
  done();
  return result;
}

export async function setUserTeam(userId: string, teamId: string | null) {
  const session = await requirePermission("roles.manage");
  const result = await core.setTeam(db, {
    actorId: session.user.id,
    userId: assertId(userId, "Mã user"),
    teamId: teamId === null ? null : assertId(teamId, "Mã team"),
  });
  done();
  return result;
}

export async function grantUserPermission(userId: string, permission: string) {
  const session = await requirePermission("roles.manage");
  const result = await core.grantPermission(db, { actorId: session.user.id, userId: assertId(userId, "Mã user"), permission });
  done();
  return result;
}

export async function revokeUserPermission(userId: string, permission: string) {
  const session = await requirePermission("roles.manage");
  const result = await core.revokePermission(db, { actorId: session.user.id, userId: assertId(userId, "Mã user"), permission });
  done();
  return result;
}

export async function createV63Team(name: string, managerId: string | null) {
  const session = await requirePermission("roles.manage");
  const result = await core.createTeam(db, {
    actorId: session.user.id,
    name,
    managerId: managerId === null ? null : assertId(managerId, "Mã user"),
  });
  done();
  return result;
}

export async function archiveV63Team(teamId: string) {
  const session = await requirePermission("roles.manage");
  const result = await core.archiveTeam(db, { actorId: session.user.id, teamId: assertId(teamId, "Mã team") });
  done();
  return result;
}
