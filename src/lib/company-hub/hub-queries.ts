import "server-only";
import { db } from "@/lib/db";
import type { HubFilters, HubGroupCounts, HubTab, HubViewer } from "@/lib/company-hub/hub-model";
import {
  countHubGroups,
  getCompanyInfo,
  getMarketUpdate,
  getTemplateWithVersions,
  getTraining,
  listCompanyInfo,
  listMarketUpdates,
  listTemplateServiceGroups,
  listTemplates,
  listTraining,
  loadFormOptions,
  type HubFormOptions,
  type InfoRow,
  type MarketRow,
  type TemplateRow,
  type TrainingRow,
} from "@/lib/company-hub/hub-store";

// Loader server-only của trang /company-hub (OGS-34). Người gọi (page) đã kiểm viewer.canView; điều kiện mức chia sẻ áp trong hub-store.

export type HubTabData =
  | { tab: "info"; rows: InfoRow[] }
  | { tab: "templates"; rows: TemplateRow[] }
  | { tab: "training"; rows: TrainingRow[] }
  | { tab: "market"; rows: MarketRow[] };

/**
 * Danh sách 1 tab theo bộ lọc (OGS-207) + số trên chip nhóm (cùng quyền + bộ lọc, không tính chip) + lựa chọn form. `hasAny` = tab có
 * ít nhất 1 tài liệu người xem thấy (không lọc) — để phân biệt "tab trống" với "không có tài liệu khớp bộ lọc".
 */
export async function loadHubTab(
  viewer: HubViewer,
  tab: HubTab,
  filters: HubFilters,
): Promise<{ data: HubTabData; options: HubFormOptions | null; counts: HubGroupCounts; hasAny: boolean; serviceGroups: string[] }> {
  if (!viewer.canView) throw new Error("company-hub: thiếu quyền xem");
  const options = loadOptions(viewer, tab);
  const data: Promise<HubTabData> = (async () => {
    switch (tab) {
      case "info":
        return { tab, rows: await listCompanyInfo(db, viewer, filters) };
      case "templates":
        return { tab, rows: await listTemplates(db, viewer, filters) };
      case "training":
        return { tab, rows: await listTraining(db, viewer, filters) };
      case "market":
        return { tab, rows: await listMarketUpdates(db, viewer, filters) };
    }
  })();
  const counts = countHubGroups(db, viewer, tab, filters);
  const services = tab === "templates" ? listTemplateServiceGroups(db, viewer) : Promise.resolve([]);
  const [d, o, c, serviceGroups] = await Promise.all([data, options, counts, services]);
  const hasAny = d.rows.length > 0 || c.total > 0 || (await countHubGroups(db, viewer, tab)).total > 0;
  return { data: d, options: o, counts: c, hasAny, serviceGroups };
}

/** Lựa chọn của form Sửa (người quản lý; Market Update không cần). */
export function loadOptions(viewer: HubViewer, tab: HubTab): Promise<HubFormOptions | null> {
  return viewer.canManage && tab !== "market" ? loadFormOptions(db, viewer) : Promise.resolve(null);
}

export function loadInfoDetail(viewer: HubViewer, id: string) {
  return viewer.canView ? getCompanyInfo(db, viewer, id) : Promise.resolve(null);
}

export function loadMarketDetail(viewer: HubViewer, id: string) {
  return viewer.canView ? getMarketUpdate(db, viewer, id) : Promise.resolve(null);
}

export function loadTemplateDetail(viewer: HubViewer, id: string) {
  return viewer.canView ? getTemplateWithVersions(db, viewer, id) : Promise.resolve(null);
}

export function loadTrainingDetail(viewer: HubViewer, id: string) {
  return viewer.canView ? getTraining(db, viewer, id) : Promise.resolve(null);
}
