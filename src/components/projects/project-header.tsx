"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Bot, CalendarDays, ChevronLeft, Lock, Package, Pencil, Trash2, Users, X } from "lucide-react";
import { deleteProject, removeProjectMember } from "@/actions/projects";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import { formatRange } from "@/lib/projects/format";
import { progressPct } from "@/lib/projects/model";
import { isPlanItemHeld, LEAVE_PROJECT_NOTE } from "@/lib/projects/plan-item";
import { lockedProjectMemberIds } from "@/lib/projects/project-visibility";
import type { ProjectDetail, ProjectPerson } from "@/lib/projects/types";
import { cn } from "@/lib/utils";
import type { EditFocus } from "./project-edit-dialog";
import { ProjectCheckInStatus } from "./project-status";
import { useProjectAction } from "./use-project-action";
import { ProjectCodeTag } from "./project-prj-facts";
import { CARD, DANGER_GHOST_BUTTON, FOCUS, GHOST_BUTTON, PersonAvatar, ProgressBar, projectsHref } from "./project-ui";

// Đầu trang dự án: quay lại danh sách, tên + viên trạng thái check-in kèm ngày check-in gần nhất (EXC-1401 — viên trạng thái plan của
// Agent PO vẫn ở khối Plan), nhãn "Riêng tư" (EXC-1788), sản phẩm, thời gian, người phụ trách, Agent lên plan (nếu có), người tham gia,
// tiến độ việc; Sửa / Xoá. Người sửa được dự án gỡ nhanh người tham gia bằng nút × (EXC-1829 — PIC / người tạo khoá như hộp Sửa).

function MetaItem({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      {icon}
      {children}
    </span>
  );
}

export function ProjectHeader({ detail, onEdit }: { detail: ProjectDetail; onEdit: (focus: EditFocus) => void }) {
  const router = useRouter();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<ProjectPerson | null>(null);
  const member = useProjectAction();
  const lockedMembers = lockedProjectMemberIds(detail.owner?.id ?? null, detail.createdById);
  const range = formatRange(detail.startDate, detail.endDate);
  const pct = progressPct(detail.taskDone, detail.taskTotal);
  // Dự án còn Epic / việc PO đề xuất chưa duyệt (hoặc đã bỏ) → hộp xoá nói rõ chuyện gì xảy ra với chúng.
  const hasPoItems = detail.groups.some((g) => isPlanItemHeld(g.planState) || g.tasks.some((t) => isPlanItemHeld(t.planState)));

  const remove = async () => {
    setDeleting(true);
    try {
      await deleteProject({ id: detail.id });
      toast.success("Đã xoá dự án");
      router.push(projectsHref(detail.spaceId));
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không xoá được dự án"));
      setDeleting(false);
    }
  };

  const removeMember = async (person: ProjectPerson) => {
    const ok = await member.run(() => removeProjectMember({ projectId: detail.id, userId: person.id }), {
      ok: `Đã gỡ ${person.name} khỏi dự án`,
      fail: "Không gỡ được người tham gia",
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
          Projects
        </Link>
        {(detail.canEdit || detail.canDelete) && (
          <div className="-my-1 flex shrink-0 items-center gap-1">
            {detail.canEdit && (
              <button type="button" data-project-edit-open onClick={() => onEdit("name")} className={GHOST_BUTTON}>
                <Pencil size={14} aria-hidden />
                Sửa
              </button>
            )}
            {detail.canDelete && (
              <button type="button" data-project-delete onClick={() => setConfirmDelete(true)} className={DANGER_GHOST_BUTTON}>
                <Trash2 size={14} aria-hidden />
                Xoá
              </button>
            )}
          </div>
        )}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <h2 className="min-w-0 break-words text-[20px] font-semibold leading-snug text-slate-900">
          {detail.projectCode && (
            <>
              <ProjectCodeTag code={detail.projectCode} className="inline-block -translate-y-0.5 text-[12px]" />{" "}
            </>
          )}
          {detail.name}
        </h2>
        {detail.visibility === "PRIVATE" && (
          <span
            data-project-private
            className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[12px] font-medium text-slate-700"
          >
            <Lock size={12} aria-hidden className="text-slate-500" />
            Riêng tư
          </span>
        )}
        <ProjectCheckInStatus status={detail.status} updatedAt={detail.statusUpdatedAt} />
      </div>
      <p className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-slate-700">
        <MetaItem icon={<Package size={14} aria-hidden className="shrink-0 text-slate-500" />}>
          {detail.product ? (
            <span className="truncate font-medium text-slate-800">
              <span className="sr-only">Sản phẩm: </span>
              {detail.product.name}
            </span>
          ) : (
            <span className="text-slate-500">Chưa gắn sản phẩm</span>
          )}
        </MetaItem>
        <MetaItem icon={<CalendarDays size={14} aria-hidden className="shrink-0 text-slate-500" />}>
          {range ? <span className="tabular-nums">{range}</span> : <span className="text-slate-500">Chưa có ngày</span>}
        </MetaItem>
        <MetaItem>
          {detail.owner ? (
            <>
              <PersonAvatar person={detail.owner} size="sm" />
              <span className="truncate">
                <span className="sr-only">Người phụ trách: </span>
                <span className="font-medium text-slate-800">{detail.owner.name}</span>
              </span>
            </>
          ) : (
            <span className="text-slate-500">Chưa có người phụ trách</span>
          )}
        </MetaItem>
        {detail.planner && (
          <MetaItem icon={<Bot size={14} aria-hidden className="shrink-0 text-slate-500" />}>
            <span className="truncate">
              <span className="sr-only">Agent lên plan: </span>
              <span className="font-medium text-slate-800">{detail.planner.name}</span>
              <span className="text-slate-500"> lên plan</span>
            </span>
          </MetaItem>
        )}
      </p>
      <div data-project-members className="mt-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 text-[13px] text-slate-700">
        <span className="inline-flex shrink-0 items-center gap-1.5 text-slate-600">
          <Users size={14} aria-hidden className="text-slate-500" />
          Người tham gia:
        </span>
        {detail.participants.length === 0 ? (
          <span className="text-slate-500">Chưa có người tham gia</span>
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
                    aria-label={`Gỡ ${p.name} khỏi dự án`}
                    title="Gỡ khỏi dự án"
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
            "Chưa có việc nào"
          ) : (
            <>
              <span className="font-semibold text-slate-900">{detail.taskDone}</span>/{detail.taskTotal} việc xong
              <span className="text-slate-500"> · {pct}% theo task</span>
            </>
          )}
        </p>
        {detail.taskTotal > 0 && <ProgressBar pct={pct} label={`Đã xong ${pct}% việc của dự án`} className="w-full max-w-xs" />}
      </div>
      <ConfirmDialog
        open={confirmDelete}
        variant="danger"
        title={`Xoá dự án “${detail.name}”?`}
        description={`Chỉ tiêu và mục tiêu của dự án sẽ bị xoá. Các epic và công việc vẫn giữ nguyên ở Backlog và Timeline.${
          hasPoItems ? ` ${LEAVE_PROJECT_NOTE}` : ""
        }`}
        confirmLabel="Xoá dự án"
        cancelLabel="Huỷ"
        busy={deleting}
        busyLabel="Đang xoá…"
        onConfirm={() => void remove()}
        onCancel={() => setConfirmDelete(false)}
      />
      <ConfirmDialog
        open={confirmRemove !== null}
        variant="danger"
        title="Gỡ người tham gia"
        description={confirmRemove ? `${confirmRemove.name} sẽ không còn xem được dự án này. Gỡ khỏi dự án?` : undefined}
        confirmLabel="Gỡ"
        cancelLabel="Huỷ"
        busy={member.busy}
        busyLabel="Đang gỡ…"
        onConfirm={() => confirmRemove && void removeMember(confirmRemove)}
        onCancel={() => setConfirmRemove(null)}
      />
    </header>
  );
}
