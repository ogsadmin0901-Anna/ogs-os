"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireHubManage, requireHubView } from "@/lib/company-hub/hub-access";
import { getHubT } from "@/lib/company-hub/hub-locale";
import { checkHubLink, type HubViewer } from "@/lib/company-hub/hub-model";
import {
  approveMarketUpdate,
  deleteCompanyInfo,
  deleteMarketUpdate,
  deleteTemplate,
  deleteTraining,
  HubStoreError,
  listTemplateVersions,
  saveCompanyInfo,
  saveMarketUpdate,
  saveTemplate,
  saveTraining,
  type SaveResult,
  type VersionRow,
} from "@/lib/company-hub/hub-store";

// Company Hub (OGS-34) — server action. Đọc: companyHub.view; ghi / duyệt: companyHub.manage (requireHub*). Mức chia sẻ lọc trong
// hub-store: bản ghi Nội bộ cốt lõi với người không có quyền trả "Không tìm thấy bản ghi" như id không tồn tại.
// Không mở cho agent / MCP (OS_BLOCKED_MODULES /^company-hub/).

export interface HubSaveResult {
  id: string;
  /** Link sai định dạng / khác tên miền cho phép — vẫn lưu, màn hình báo "Link có thể hỏng". */
  linkWarning: boolean;
}

async function hubFail(err: unknown): Promise<never> {
  if (err instanceof HubStoreError) throw new ActionError((await getHubT()).t(`errors.${err.code}`));
  throw err;
}

async function write(fn: (viewer: HubViewer) => Promise<SaveResult | void>): Promise<HubSaveResult | null> {
  const { viewer } = await requireHubManage();
  let result: SaveResult | void;
  try {
    result = await fn(viewer);
  } catch (err) {
    return hubFail(err);
  }
  revalidatePath("/company-hub", "layout");
  return result ? { id: result.id, linkWarning: !!result.url && checkHubLink(result.url) !== "ok" } : null;
}

const idOf = (v: unknown) => (typeof v === "string" ? v.slice(0, 40) : "");

export async function saveHubCompanyInfo(input: unknown) {
  return write((viewer) => saveCompanyInfo(db, viewer, input));
}

export async function deleteHubCompanyInfo(id: unknown) {
  await write((viewer) => deleteCompanyInfo(db, viewer, idOf(id)));
}

export async function saveHubTemplate(input: unknown) {
  return write((viewer) => saveTemplate(db, viewer, input));
}

export async function deleteHubTemplate(id: unknown) {
  await write((viewer) => deleteTemplate(db, viewer, idOf(id)));
}

export async function saveHubTraining(input: unknown) {
  return write((viewer) => saveTraining(db, viewer, input));
}

export async function deleteHubTraining(id: unknown) {
  await write((viewer) => deleteTraining(db, viewer, idOf(id)));
}

export async function saveHubMarketUpdate(input: unknown) {
  return write((viewer) => saveMarketUpdate(db, viewer, input));
}

export async function approveHubMarketUpdate(id: unknown) {
  await write((viewer) => approveMarketUpdate(db, viewer, idOf(id)));
}

export async function deleteHubMarketUpdate(id: unknown) {
  await write((viewer) => deleteMarketUpdate(db, viewer, idOf(id)));
}

/** Danh sách phiên bản của 1 mẫu (lọc qua mức chia sẻ của mẫu) — mẫu không thấy → "Không tìm thấy bản ghi". */
export async function getHubTemplateVersions(templateId: unknown): Promise<VersionRow[]> {
  const { viewer } = await requireHubView();
  const rows = await listTemplateVersions(db, viewer, idOf(templateId));
  if (!rows) throw new ActionError((await getHubT()).t("errors.notFound"));
  return rows;
}
