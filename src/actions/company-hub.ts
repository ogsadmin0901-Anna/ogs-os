"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireHubDelete, requireHubManage, requireHubView } from "@/lib/company-hub/hub-access";
import { getHubT } from "@/lib/company-hub/hub-locale";
import { deleteHubObjects } from "@/lib/company-hub/hub-files";
import type { HubViewer } from "@/lib/company-hub/hub-model";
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
  type DeleteResult,
  type SaveResult,
  type VersionRow,
} from "@/lib/company-hub/hub-store";

// Company Hub (OGS-34, OGS-99) — server action. Đọc: companyHub.view; thêm / sửa / duyệt: companyHub.manage; xoá: companyHub.delete
// (OGS-252 — chỉ CEO cũ / V6.3 và People, Admin không tự có) (requireHub*). Mức chia sẻ lọc
// trong hub-store: bản ghi Nội bộ cốt lõi với người không có quyền trả "Không tìm thấy bản ghi" như id không tồn tại.
// Lưu nhận nội dung + danh sách link (http/https) + file (giữ theo id, gắn file vừa tải theo khoá); file bị bỏ / xoá theo dòng → xoá
// object R2 sau khi DB đã ghi xong. Không mở cho agent / MCP (OS_BLOCKED_MODULES /^company-hub/).

export interface HubSaveResult {
  id: string;
}

async function hubFail(err: unknown): Promise<never> {
  if (err instanceof HubStoreError) throw new ActionError((await getHubT()).t(`errors.${err.code}`));
  throw err;
}

type HubGuard = () => Promise<{ viewer: HubViewer }>;

async function write(fn: (viewer: HubViewer) => Promise<SaveResult | DeleteResult | void>, guard: HubGuard = requireHubManage): Promise<HubSaveResult | null> {
  const { viewer } = await guard();
  let result: SaveResult | DeleteResult | void;
  try {
    result = await fn(viewer);
  } catch (err) {
    return hubFail(err);
  }
  if (result?.removedKeys.length) await deleteHubObjects(result.removedKeys);
  revalidatePath("/company-hub", "layout");
  return result && "id" in result ? { id: result.id } : null;
}

/** Xoá: kiểm quyền Xoá riêng (không phải quyền Quản lý). */
const remove = (fn: (viewer: HubViewer) => Promise<DeleteResult>) => write(fn, requireHubDelete);

const idOf = (v: unknown) => (typeof v === "string" ? v.slice(0, 40) : "");

export async function saveHubCompanyInfo(input: unknown) {
  return write((viewer) => saveCompanyInfo(db, viewer, input));
}

export async function deleteHubCompanyInfo(id: unknown) {
  await remove((viewer) => deleteCompanyInfo(db, viewer, idOf(id)));
}

export async function saveHubTemplate(input: unknown) {
  return write((viewer) => saveTemplate(db, viewer, input));
}

export async function deleteHubTemplate(id: unknown) {
  await remove((viewer) => deleteTemplate(db, viewer, idOf(id)));
}

export async function saveHubTraining(input: unknown) {
  return write((viewer) => saveTraining(db, viewer, input));
}

export async function deleteHubTraining(id: unknown) {
  await remove((viewer) => deleteTraining(db, viewer, idOf(id)));
}

export async function saveHubMarketUpdate(input: unknown) {
  return write((viewer) => saveMarketUpdate(db, viewer, input));
}

export async function approveHubMarketUpdate(id: unknown) {
  await write((viewer) => approveMarketUpdate(db, viewer, idOf(id)));
}

export async function deleteHubMarketUpdate(id: unknown) {
  await remove((viewer) => deleteMarketUpdate(db, viewer, idOf(id)));
}

/** Danh sách phiên bản của 1 mẫu (lọc qua mức chia sẻ của mẫu) — mẫu không thấy → "Không tìm thấy bản ghi". */
export async function getHubTemplateVersions(templateId: unknown): Promise<VersionRow[]> {
  const { viewer } = await requireHubView();
  const rows = await listTemplateVersions(db, viewer, idOf(templateId));
  if (!rows) throw new ActionError((await getHubT()).t("errors.notFound"));
  return rows;
}
