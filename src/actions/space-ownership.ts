"use server";

import { requireAuth } from "@/lib/require-auth";
import { canAccessSpace } from "@/lib/authz";
import { canDeleteSpace } from "@/lib/space-ownership";

/** Cờ UI: người xem được xoá space này (Owner của space hoặc global ADMIN). deleteSpace (actions/spaces.ts) kiểm lại. */
export async function getCanDeleteSpace(spaceId: string): Promise<boolean> {
  const session = await requireAuth();
  if (!(await canAccessSpace(session, spaceId))) return false;
  return canDeleteSpace(session, spaceId);
}
