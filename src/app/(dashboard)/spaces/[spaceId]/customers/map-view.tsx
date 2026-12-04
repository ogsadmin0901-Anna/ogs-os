import { unstable_rethrow } from "next/navigation";
import { getCustomerMap } from "@/actions/crm-customer-stages";
import { getCustomerTabCounts } from "@/actions/crm";
import { loadCrmPeople } from "@/components/crm/crm-people";
import { CustomerMapBoard } from "@/components/crm/customer-map-board";
import { CustomerPageTabs, CustomerViewSwitch } from "@/components/crm/customer-page-tabs";
import { ActionError } from "@/lib/action-error";
import type { CustomerListTab } from "@/lib/crm/customer-profile";
import { KANBAN_SEARCH_MAX, resolveOwnerFilter } from "@/lib/crm/customer-stage-model";
import { AccessNotice, param } from "@/components/crm/crm-page-utils";

// Kiểu xem Bản đồ của trang Khách hàng (EXC-2219): ghim khách có vị trí của tab đang mở (Khách hàng / B2B), cùng bộ lọc +
// cùng lọc sale mặc định + cùng quyền xem với Kanban (spec G3) — trang chỉ gọi khi người xem dùng được Kanban.
export async function CustomerMapView({ spaceId, sp, tab }: {
  spaceId: string;
  sp: Record<string, string | string[] | undefined>;
  tab: CustomerListTab;
}) {
  const source = param(sp, "src").slice(0, 40);
  const province = param(sp, "prov").slice(0, 100);
  const group = param(sp, "grp").slice(0, 40);
  const q = param(sp, "q").trim().slice(0, KANBAN_SEARCH_MAX);
  let loaded: [Awaited<ReturnType<typeof loadCrmPeople>>, Awaited<ReturnType<typeof getCustomerMap>>, string];
  const countsPromise = getCustomerTabCounts(spaceId).catch(() => null);
  const viewSwitch = <CustomerViewSwitch active="map" canKanban hasSheet />;
  try {
    const ctx = await loadCrmPeople(spaceId);
    const owner = resolveOwnerFilter(param(sp, "owner").slice(0, 40), ctx.me.id, ctx.members.map((m) => m.id));
    const data = await getCustomerMap({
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
      <CustomerMapBoard spaceId={spaceId} members={ctx.members} data={data} filters={{ owner, source, province, group, q }} toolbar={viewSwitch} />
    </div>
  );
}
