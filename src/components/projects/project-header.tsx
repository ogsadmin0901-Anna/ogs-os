"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Bot, CalendarDays, ChevronLeft, Hash, Lock, Package, Pencil, Trash2, Users, X } from "lucide-react";
import { deleteProject, removeProjectMember } from "@/actions/projects";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import { formatRange } from "@/lib/projects/format";
import { progressPct } from "@/lib/projects/model";
import { isPlanItemHeld } from "@/lib/projects/plan-item";
import { lockedProjectMemberIds } from "@/lib/projects/project-visibility";
import type { ProjectDetail, ProjectPerson } from "@/lib/projects/types";
import { cn } from "@/lib/utils";
import type { EditFocus } from "./project-edit-dialog";
import { ProjectCheckInStatus } from "./project-status";
import { ProjectCodeDialog } from "./project-code-dialog";
import { useProjectAction } from "./use-project-action";
import { ProjectCodeTag } from "./project-prj-facts";
import { CARD, DANGER_GHOST_BUTTON, FOCUS, GHOST_BUTTON, PersonAvatar, ProgressBar, projectsHref } from "./project-ui";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";

// Đầu trang dự án: quay lại danh sách, tên + viên trạng thái check-in kèm ngày check-in gần nhất (EXC-1401 — viên trạng thái plan của
// Agent PO vẫn ở khối Plan), nhãn "Riêng tư" (EXC-1788), sản phẩm, thời gian, người phụ trách, Agent lên plan (nếu có), người tham gia,
// tiến độ việc; Sửa / Xoá. Người sửa được dự án gỡ nhanh người tham gia bằng nút × (EXC-1829 — PIC / người tạo khoá như hộp Sửa).
// "Đổi mã" (OGS-115): chỉ Admin hệ thống thấy (detail.canChangeCode) — mở hộp nhập mã + xác nhận, server kiểm lại.

function MetaItem({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      {icon}
      {children}
    </span>
  );
}

/** OGS-212 — dự án khách: tiêu đề "{Tên dự án} · {PRJ}" + dòng phụ "{Khách} → {Nhãn} → {PRJ}". */
export interface ClientHeaderLine {
  customer: string | null;
  brand: string | null;
}

export function ProjectHeader({
  detail,
  onEdit,
  clientLine = null,
}: {
  detail: ProjectDetail;
  onEdit: (focus: EditFocus) => void;
  clientLine?: ClientHeaderLine | null;
}) {
  const tlLibText = useTranslations("common.libText");
  const locale = useAppLocale();
  const tr = useTranslations("components.projects.projectHeader");
  const router = useRouter();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<ProjectPerson | null>(null);
  const member = useProjectAction();
  const lockedMembers = lockedProjectMemberIds(detail.owner?.id ?? null, detail.createdById);
  const range = formatRange(detail.startDate, detail.endDate, locale);
  const pct = progressPct(detail.taskDone, detail.taskTotal);
  // Dự án còn Epic / việc PO đề xuất chưa duyệt (hoặc đã bỏ) → hộp xoá nói rõ chuyện gì xảy ra với chúng.
  const hasPoItems = detail.groups.some((g) => isPlanItemHeld(g.planState) || g.tasks.some((t) => isPlanItemHeld(t.planState)));

  const remove = async () => {
    setDeleting(true);
    try {
      await deleteProject({ id: detail.id });
      toast.success(tr("daXoaDuAn"));
      router.push(projectsHref(detail.spaceId));
    } catch (err) {
      toast.error(actionErrorMessage(err, tr("khongXoaDuocDuAn")));
      setDeleting(false);
    }
  };

  const removeMember = async (person: ProjectPerson) => {
    const ok = await member.run(() => removeProjectMember({ projectId: detail.id, userId: person.id }), {
      ok: tr("daGoKhoiDuAn", { name: person.name }),
      fail: tr("khongGoDuocNguoiTham"),
    });
    if (ok) setConfirmRemove(null);
  };

  // owner 2026-11-27 (EXC-1829): dự án Riêng tư → hỏi trước vì người bị gỡ mất quyền xem; Công khai → gỡ luôn.
  const requestRemove = (person: ProjectPerson) => {
    if (member.busy) return;
    if (detail.visibility === "PRIVATE") setConfirmRemove(person);
    else void removeMember(person);
  };

  return (
    <header data-project-header className={cn(CARD, "p-4 sm:p-5")}>
      <div className="flex items-center justify-between gap-3">
        <Link
          href={projectsHref(detail.spaceId)}
          className={cn("inline-flex items-center gap-0.5 rounded text-[13px] font-medium text-slate-600 hover:text-blue-700", FOCUS)}
        >
          <ChevronLeft size={15} aria-hidden />
          {tr("projects")}
        </Link>
        {(detail.canEdit || detail.canDelete || detail.canChangeCode) && (
          <div className="-my-1 flex shrink-0 items-center gap-1">
            {detail.canChangeCode && (
              <button type="button" data-project-code-open onClick={() => setCodeOpen(true)} title={tr("doiMaDuAnTitle")} className={GHOST_BUTTON}>
                <Hash size={14} aria-hidden />
                {tr("doiMaDuAn")}
              </button>
            )}
            {detail.canEdit && (
              <button type="button" data-project-edit-open onClick={() => onEdit("name")} className={GHOST_BUTTON}>
                <Pencil size={14} aria-hidden />
                {tr("sua")}
              </button>
            )}
            {detail.canDelete && (
              <button type="button" data-project-delete onClick={() => setConfirmDelete(true)} className={DANGER_GHOST_BUTTON}>
                <Trash2 size={14} aria-hidden />
                {tr("xoa")}
              </button>
            )}
          </div>
        )}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        {clientLine ? (
          <h2 data-client-project-title className="min-w-0 break-words text-[20px] font-semibold leading-snug text-slate-900">
            {detail.projectCode ? `${detail.name} · ${detail.projectCode}` : detail.name}
          </h2>
        ) : (
          <h2 className="min-w-0 break-words text-[20px] font-semibold leading-snug text-slate-900">
            {detail.projectCode && (
              <>
                <ProjectCodeTag code={detail.projectCode} className="inline-block -translate-y-0.5 text-[12px]" />{" "}
              </>
            )}
            {detail.name}
          </h2>
        )}
        {detail.visibility === "PRIVATE" && (
          <span
            data-project-private
            className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[12px] font-medium text-slate-700"
          >
            <Lock size={12} aria-hidden className="text-slate-500" />
            {tr("riengTu")}
          </span>
        )}
        <ProjectCheckInStatus status={detail.status} updatedAt={detail.statusUpdatedAt} />
      </div>
      {clientLine && (
        <p data-client-project-path className="mt-1 break-words text-[13px] text-slate-600">
          {[clientLine.customer ?? "—", clientLine.brand ?? "—", detail.projectCode ?? "—"].join(" → ")}
        </p>
      )}
      <p className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-slate-700">
        <MetaItem icon={<Package size={14} aria-hidden className="shrink-0 text-slate-500" />}>
          {detail.product ? (
            <span className="truncate font-medium text-slate-800">
              <span className="sr-only">{tr("sanPham")} </span>
              {detail.product.name}
            </span>
          ) : (
            <span className="text-slate-500">{tr("chuaGanSanPham")}</span>
          )}
        </MetaItem>
        <MetaItem icon={<CalendarDays size={14} aria-hidden className="shrink-0 text-slate-500" />}>
          {range ? <span className="tabular-nums">{range}</span> : <span className="text-slate-500">{tr("chuaCoNgay")}</span>}
        </MetaItem>
        <MetaItem>
          {detail.owner ? (
            <>
              <PersonAvatar person={detail.owner} size="sm" />
              <span className="truncate">
                <span className="sr-only">{tr("nguoiPhuTrach")} </span>
                <span className="font-medium text-slate-800">{detail.owner.name}</span>
              </span>
            </>
          ) : (
            <span className="text-slate-500">{tr("chuaCoNguoiPhuTrach")}</span>
          )}
        </MetaItem>
        {detail.planner && (
          <MetaItem icon={<Bot size={14} aria-hidden className="shrink-0 text-slate-500" />}>
            <span className="truncate">
              <span className="sr-only">{tr("agentLenPlan")} </span>
              <span className="font-medium text-slate-800">{detail.planner.name}</span>
              <span className="text-slate-500"> {tr("lenPlan")}</span>
            </span>
          </MetaItem>
        )}
      </p>
      <div data-project-members className="mt-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 text-[13px] text-slate-700">
        <span className="inline-flex shrink-0 items-center gap-1.5 text-slate-600">
          <Users size={14} aria-hidden className="text-slate-500" />
          {tr("nguoiThamGia")}
        </span>
        {detail.participants.length === 0 ? (
          <span className="text-slate-500">{tr("chuaCoNguoiThamGia")}</span>
        ) : (
          <ul className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
            {detail.participants.map((p) => (
              <li key={p.id} data-project-member={p.id} className="inline-flex min-w-0 max-w-full items-center gap-1.5">
                <PersonAvatar person={p} size="sm" />
                <span className="min-w-0 truncate font-medium text-slate-800">{p.name}</span>
                {detail.canEdit && !lockedMembers.includes(p.id) && (
                  <button
                    type="button"
                    data-project-member-remove
                    onClick={() => requestRemove(p)}
                    disabled={member.busy}
                    aria-label={tr("goKhoiDuAn", { name: p.name })}
                    title={tr("goKhoiDuAn2")}
                    className={cn(
                      "-my-1 -ml-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50",
                      FOCUS,
                    )}
                  >
                    <X size={14} aria-hidden />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <p className="text-[13px] tabular-nums text-slate-700">
          {detail.taskTotal === 0 ? (
            tr("chuaCoViecNao")
          ) : (
            <>
              <span className="font-semibold text-slate-900">{detail.taskDone}</span>{tr("viecXong", { taskTotal: detail.taskTotal })}
              <span className="text-slate-500"> {tr("theoTask", { pct })}</span>
            </>
          )}
        </p>
        {detail.taskTotal > 0 && <ProgressBar pct={pct} label={tr("daXongViecCuaDu", { pct })} className="w-full max-w-xs" />}
      </div>
      {codeOpen && <ProjectCodeDialog project={detail} onClose={() => setCodeOpen(false)} />}
      <ConfirmDialog
        open={confirmDelete}
        variant="danger"
        title={tr("xoaDuAn", { name: detail.name })}
        description={tr("chiTieuVaMucTieu", { value: hasPoItems ? ` ${tlLibText("LEAVE_PROJECT_NOTE")}` : "" })}
        confirmLabel={tr("xoaDuAn2")}
        cancelLabel={tr("huy")}
        busy={deleting}
        busyLabel={tr("dangXoa")}
        onConfirm={() => void remove()}
        onCancel={() => setConfirmDelete(false)}
      />
      <ConfirmDialog
        open={confirmRemove !== null}
        variant="danger"
        title={tr("goNguoiThamGia")}
        description={confirmRemove ? tr("seKhongConXemDuoc", { name: confirmRemove.name }) : undefined}
        confirmLabel={tr("go")}
        cancelLabel={tr("huy")}
        busy={member.busy}
        busyLabel={tr("dangGo")}
        onConfirm={() => confirmRemove && void removeMember(confirmRemove)}
        onCancel={() => setConfirmRemove(null)}
      />
    </header>
  );
}
