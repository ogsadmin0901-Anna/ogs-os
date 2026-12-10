import "server-only";
import { db } from "@/lib/db";
import type { HubTab, HubViewer } from "@/lib/company-hub/hub-model";
import {
  getTemplateWithVersions,
  getTraining,
  listCompanyInfo,
  listMarketUpdates,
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

export async function loadHubTab(viewer: HubViewer, tab: HubTab, q: string): Promise<{ data: HubTabData; options: HubFormOptions | null }> {
  if (!viewer.canView) throw new Error("company-hub: thiếu quyền xem");
  const options = viewer.canManage && tab !== "market" ? loadFormOptions(db, viewer) : Promise.resolve(null);
  const data: Promise<HubTabData> = (async () => {
    switch (tab) {
      case "info":
        return { tab, rows: await listCompanyInfo(db, viewer, q) };
      case "templates":
        return { tab, rows: await listTemplates(db, viewer, q) };
      case "training":
        return { tab, rows: await listTraining(db, viewer, q) };
      case "market":
        return { tab, rows: await listMarketUpdates(db, viewer, q) };
    }
  })();
  const [d, o] = await Promise.all([data, options]);
  return { data: d, options: o };
}

export function loadTemplateDetail(viewer: HubViewer, id: string) {
  return viewer.canView ? getTemplateWithVersions(db, viewer, id) : Promise.resolve(null);
}

export function loadTrainingDetail(viewer: HubViewer, id: string) {
  return viewer.canView ? getTraining(db, viewer, id) : Promise.resolve(null);
}
