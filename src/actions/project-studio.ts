"use server";

// OGS-368 — form Tạo dự án của Create Studio V3 (#project — src/components/create-studio/project-create-studio.tsx):
//  - getProjectStudioForm: dữ liệu form (Khách + Nhãn của space Khách hàng, Dịch vụ, PIC, quyền) — người không tạo được gì → lỗi.
//  - getProjectStudioQuote: báo giá CEO đã duyệt đang dùng của 1 Nhãn (+ xác nhận đã ghi link email, PRJ đã cấp).
//  - createProjectFromStudio: dự án khách → createClientProjectFor (luật báo giá + email, CEO / Finance — cùng đường POST /api/v1/projects);
//    dự án nội bộ → createProject (quyền tạo dự án của space như cũ, AC8). Lỗi ở 1 ô → trả { ok: false, field, message } để form hiện ngay
//    dưới ô; lỗi khác ném ActionError (vùng lỗi chung).

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { getSpaceAccess } from "@/lib/authz";
import { isId } from "@/lib/ids";
import { hasProjectsSpaceType } from "@/lib/space-types";
import { canIssueProjects } from "@/lib/annexes/annex-server";
import { projectHrefOf } from "@/lib/annexes/annex-model";
import { createProject } from "@/actions/projects";
import { approvedQuoteOfBrand, createClientProjectFor } from "@/lib/projects/project-issue-server";
import { WORKING_LINK_FILE_NAME } from "@/lib/projects/project-issue-store";
import {
  PROJECT_ISSUE_MSG,
  PROJECT_NAME_MAX,
  PROJECT_NOTE_MAX,
  ProjectIssueError,
  WORKING_LINK_MAX,
  httpUrlOf,
  type ProjectIssueField,
} from "@/lib/projects/project-issue-model";
import type { ProjectStudioQuote } from "@/lib/projects/project-studio-model";
import { cleanYmd } from "@/lib/annexes/annex-model";

/** Không tạo được dự án khách lẫn dự án nội bộ ở space này. */
const STUDIO_FORBIDDEN = "Bạn không có quyền tạo dự án ở đây";

export interface ProjectStudioOption {
  id: string;
  name: string;
}

export interface ProjectStudioFormData {
  spaceId: string;
  /** CEO / Finance — tạo dự án có Khách (cấp PRJ theo báo giá + email). */
  canClient: boolean;
  /** Quyền tạo dự án của space (dự án nội bộ — AC8). */
  canInternal: boolean;
  customers: (ProjectStudioOption & { code: string | null })[];
  brands: (ProjectStudioOption & { customerId: string })[];
  services: ProjectStudioOption[];
  people: ProjectStudioOption[];
  /** PIC mặc định = người tạo (v3) — "" nếu người tạo không ở space. */
  defaultPicId: string;
  /** Khách mở sẵn (ngữ cảnh Client Studio) — "" = chưa chọn. */
  defaultCustomerId: string;
}

export async function getProjectStudioForm(spaceId: string, customerId?: string | null): Promise<ProjectStudioFormData> {
  const session = await requireAuth();
  const access = await getSpaceAccess(session, spaceId);
  const projectsSpace = hasProjectsSpaceType(access.spaceType);
  const [canClient, people] = await Promise.all([
    canIssueProjects(session),
    db.spaceMember.findMany({
      where: { spaceId: access.spaceId, user: { role: { not: "SYSTEM" }, locked: false } },
      select: { user: { select: { id: true, name: true } } },
      orderBy: { user: { name: "asc" } },
    }),
  ]);
  const canInternal = projectsSpace && access.canCreate;
  if (!canClient && !canInternal) throw new ActionError(STUDIO_FORBIDDEN);
  const [customers, services] = await Promise.all([
    canClient
      ? db.crmCustomer.findMany({ where: { spaceId: access.spaceId }, select: { id: true, name: true, code: true }, orderBy: { name: "asc" } })
      : Promise.resolve([]),
    db.crmServiceCategory.findMany({ where: { spaceId: access.spaceId, active: true }, select: { id: true, name: true }, orderBy: [{ order: "asc" }, { name: "asc" }] }),
  ]);
  const brands = customers.length
    ? await db.customerBrand.findMany({
        where: { customerId: { in: customers.map((c) => c.id) }, archivedAt: null },
        select: { id: true, name: true, customerId: true },
        orderBy: { name: "asc" },
      })
    : [];
  const peopleOptions = people.map((m) => ({ id: m.user.id, name: m.user.name ?? "" }));
  return {
    spaceId: access.spaceId,
    canClient,
    canInternal,
    customers,
    brands,
    services,
    people: peopleOptions,
    defaultPicId: peopleOptions.some((p) => p.id === session.user.id) ? session.user.id : "",
    defaultCustomerId: customerId && customers.some((c) => c.id === customerId) ? customerId : "",
  };
}

/** Báo giá CEO đã duyệt đang dùng của Nhãn — null = Nhãn chưa có. Chỉ CEO / Finance (approvedQuoteOfBrand kiểm). */
export async function getProjectStudioQuote(brandId: string): Promise<ProjectStudioQuote | null> {
  const session = await requireAuth();
  const q = await approvedQuoteOfBrand(session, brandId);
  return q ? { id: q.id, version: q.version, recordedEmail: q.recorded_email, issuedProject: q.issued_project } : null;
}

export type ProjectStudioResult =
  | { ok: true; id: string; spaceId: string; code: string | null; name: string; href: string; alreadyIssued: boolean; message: string | null }
  | { ok: false; field: ProjectIssueField | null; message: string };

const fieldError = (field: ProjectIssueField, message: string): ProjectStudioResult => ({ ok: false, field, message });

/** Dự án nội bộ (không Khách, không báo giá / email — AC8): kiểm ô như form, rồi tạo bằng createProject (quyền của space như cũ). */
async function createInternal(spaceId: string, body: Record<string, unknown>, userId: string): Promise<ProjectStudioResult> {
  const name = typeof body.name === "string" ? body.name.replace(/\s+/g, " ").trim() : "";
  if (!name) return fieldError("name", PROJECT_ISSUE_MSG.nameRequired);
  if (name.length > PROJECT_NAME_MAX) return fieldError("name", PROJECT_ISSUE_MSG.nameTooLong);
  const serviceId = body.service_category_id;
  if (!isId(serviceId)) return fieldError("service_category_id", PROJECT_ISSUE_MSG.serviceRequired);
  const ownerId = body.owner_id === undefined || body.owner_id === null || body.owner_id === "" ? userId : body.owner_id;
  if (!isId(ownerId)) return fieldError("owner_id", PROJECT_ISSUE_MSG.picNotFound);
  const startDate = cleanYmd(body.start_date);
  if (startDate === undefined) return fieldError("start_date", PROJECT_ISSUE_MSG.dateInvalid);
  if (startDate === null) return fieldError("start_date", PROJECT_ISSUE_MSG.startRequired);
  const endDate = cleanYmd(body.end_date);
  if (endDate === undefined) return fieldError("end_date", PROJECT_ISSUE_MSG.dateInvalid);
  if (endDate === null) return fieldError("end_date", PROJECT_ISSUE_MSG.endRequired);
  if (endDate < startDate) return fieldError("end_date", PROJECT_ISSUE_MSG.periodOrder);
  const rawLink = typeof body.working_link === "string" ? body.working_link.trim() : "";
  const workingLink = rawLink ? httpUrlOf(rawLink, WORKING_LINK_MAX) : null;
  if (rawLink && !workingLink) return fieldError("working_link", PROJECT_ISSUE_MSG.workingLinkInvalid);
  const note = typeof body.note === "string" ? body.note.trim() : "";
  if (note.length > PROJECT_NOTE_MAX) return fieldError("note", PROJECT_ISSUE_MSG.noteTooLong);
  const service = await db.crmServiceCategory.findFirst({ where: { id: serviceId, spaceId, active: true }, select: { id: true } });
  if (!service) return fieldError("service_category_id", PROJECT_ISSUE_MSG.serviceNotFound);

  const created = await createProject({ spaceId, name, startDate, endDate, ownerId, goalNote: note, isInternal: true, serviceCategoryId: service.id });
  if (workingLink) {
    await db.spaceProjectFile.create({ data: { projectId: created.id, name: WORKING_LINK_FILE_NAME, url: workingLink, createdById: userId } });
  }
  const project = await db.spaceProject.findUniqueOrThrow({ where: { id: created.id }, select: { id: true, spaceId: true, projectCode: true, name: true } });
  revalidatePath(`/spaces/${project.spaceId}/projects`, "layout");
  return { ok: true, id: project.id, spaceId: project.spaceId, code: project.projectCode, name: project.name, href: projectHrefOf(project), alreadyIssued: false, message: null };
}

/**
 * Bấm Tạo ở form Tạo dự án. `input.internal` = dự án nội bộ; còn lại thân yêu cầu như POST /api/v1/projects có client_id (clientProjectBodyOf).
 * Dự án khách: chỉ CEO / Finance (AC7), máy chủ kiểm báo giá / phiên bản / email (AC2), xác nhận đã cấp → trả PRJ cũ (AC3).
 */
export async function createProjectFromStudio(spaceId: string, input: { internal: boolean; body: Record<string, unknown> }): Promise<ProjectStudioResult> {
  const session = await requireAuth();
  if (!input || typeof input !== "object" || !input.body || typeof input.body !== "object") throw new ActionError(PROJECT_ISSUE_MSG.bodyInvalid);
  if (input.internal) {
    const access = await getSpaceAccess(session, spaceId);
    if (!hasProjectsSpaceType(access.spaceType) || !access.canCreate) throw new ActionError(STUDIO_FORBIDDEN);
    return createInternal(access.spaceId, input.body, session.user.id);
  }
  try {
    const created = await createClientProjectFor(session, input.body);
    const p = created.project;
    return { ok: true, id: p.id, spaceId: p.space_id, code: p.code, name: p.name, href: p.href, alreadyIssued: created.already_issued, message: created.message };
  } catch (err) {
    if (err instanceof ProjectIssueError && err.field) return { ok: false, field: err.field, message: err.message };
    throw err;
  }
}
