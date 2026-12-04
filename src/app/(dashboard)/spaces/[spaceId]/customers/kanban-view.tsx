import { unstable_rethrow } from "next/navigation";
import { getCustomerKanban } from "@/actions/crm-customer-stages";
import { getCustomerTabCounts } from "@/actions/crm";
import { loadCrmPeople } from "@/components/crm/crm-people";
import { CustomerKanbanBoard } from "@/components/crm/customer-kanban-board";
import { CustomerPageTabs, CustomerViewSwitch } from "@/components/crm/customer-page-tabs";
import { ActionError } from "@/lib/action-error";
import type { CustomerListTab } from "@/lib/crm/customer-profile";
import { KANBAN_SEARCH_MAX, resolveOwnerFilter } from "@/lib/crm/customer-stage-model";
import { AccessNotice, param } from "@/components/crm/crm-page-utils";

// Kiểu xem Kanban của trang Khách hàng (EXC-2191 — góp ý binh.lt: Kanban là kiểu xem như Danh sách / Sheet; bảng từ
// EXC-1953, EXC-2048, EXC-2176): cột = stage khách hàng, kéo thẻ để đổi stage, chỉ khách của tab đang mở (Khách hàng / B2B).
// Xem: thành viên space CRM (trang chỉ gọi khi người xem dùng được Kanban). Đường dẫn chưa có lọc sale → lọc theo người
// đang đăng nhập (nếu là sale của space); đã có lọc (kể cả "Tất cả") thì giữ.
export async function CustomerKanbanView({ spaceId, sp, tab }: {
  spaceId: string;
  sp: Record<string, string | string[] | undefined>;
  tab: CustomerListTab;
}) {
  const source = param(sp, "src").slice(0, 40);
  const province = param(sp, "prov").slice(0, 100);
  const group = param(sp, "grp").slice(0, 40);
  const q = param(sp, "q").trim().slice(0, KANBAN_SEARCH_MAX);
  let loaded: [Awaited<ReturnType<typeof loadCrmPeople>>, Awaited<ReturnType<typeof getCustomerKanban>>, string];
  const countsPromise = getCustomerTabCounts(spaceId).catch(() => null);
  const viewSwitch = <CustomerViewSwitch active="kanban" canKanban hasSheet />;
  try {
    // Lọc mặc định cần biết người xem có trong danh sách sale không → nạp ngữ cảnh trước rồi mới nạp bảng.
    const ctx = await loadCrmPeople(spaceId);
    const owner = resolveOwnerFilter(param(sp, "owner").slice(0, 40), ctx.me.id, ctx.members.map((m) => m.id));
    const data = await getCustomerKanban({
      spaceId,
      ownerId: owner.ownerId,
      leadSourceId: source || null,
      province: province || null,
      customerGroupId: group || null,
      q: q || null,
      tab,
    });
    loaded = [ctx, data, owner.value];
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof ActionError) {
      return (
        <div className="space-y-3">
          <CustomerPageTabs active={tab} counts={await countsPromise} />
          <div className="flex justify-end">{viewSwitch}</div>
          <AccessNotice message={err.message} />
        </div>
      );
    }
    throw err;
  }
  const [ctx, data, owner] = loaded;
  return (
    <div className="space-y-3">
      <CustomerPageTabs active={tab} counts={await countsPromise} />
      <CustomerKanbanBoard spaceId={spaceId} members={ctx.members} data={data} filters={{ owner, source, province, group, q }} toolbar={viewSwitch} />
    </div>
  );
}
