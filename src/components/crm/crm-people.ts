import "server-only";
import { getSpaceMembers } from "@/actions/spaces";
import { requireAuth } from "@/lib/require-auth";
import { withoutSystemUsers } from "@/lib/system-users-server";
import type { CrmPerson } from "@/components/crm/crm-page-utils";

/** Người xem + thành viên space (không bot / admin) cho ô PIC, lọc sale của trang Khách hàng (Kanban / Bản đồ). */
export async function loadCrmPeople(spaceId: string): Promise<{ me: CrmPerson; members: CrmPerson[] }> {
  const [session, people] = await Promise.all([requireAuth(), getSpaceMembers(spaceId).then(withoutSystemUsers)]);
  return {
    me: { id: session.user.id, name: session.user.name ?? "" },
    members: people.map((m) => ({ id: m.id, name: m.name, avatarUrl: m.avatarUrl })),
  };
}
