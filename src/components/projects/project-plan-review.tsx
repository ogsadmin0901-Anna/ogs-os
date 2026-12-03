"use client";

import { useId, useState, type ReactNode } from "react";
import Link from "next/link";
import { CircleAlert, CircleCheck, ListChecks, Sparkles } from "lucide-react";
import { startProjectPlan } from "@/actions/projects";
import type { PlanStatus } from "@/lib/projects/plan";
import { canAssignPlanner } from "@/lib/projects/plan-file-rules";
import { planCoverage } from "@/lib/projects/plan-coverage";
import { PLAN_FILTER_PARAMS, planReviewCounts } from "@/lib/projects/plan-list-filter";
import type { ProjectDetail } from "@/lib/projects/types";
import { cn } from "@/lib/utils";
import { PlanChangesDialog } from "./plan-changes-dialog";
import { PlanStatusChip } from "./plan-status-chip";
import { LIST_VIEW, PLAN_VIEW_PARAM } from "./plan/plan-view";
import { BLOCK_TITLE, CARD, projectHref, SECONDARY_BUTTON, SUBMIT_BUTTON } from "./project-ui";
import { useProjectAction } from "./use-project-action";

// Khối "Plan" trên trang dự án. Chưa có plan: nút "Lên plan" (người sửa được dự án) giao Agent PO đọc File plan + chỉ tiêu. Đã giao / có
// plan: viên trạng thái (PO đang đề xuất / đã nhờ PO / N việc chờ duyệt — planChipOf), chỉ tiêu nào đã / chưa có Epic, "N việc PO đề xuất chờ duyệt · M cần sửa" (duyệt TỪNG việc ở
// Kế hoạch → Danh sách, lọc "Chờ duyệt" — không còn nút duyệt cả plan), góp ý đã gửi. Người duyệt (PIC dự án / admin, người thật) có
// "Nhờ PO đề xuất thêm / sửa" (ghi chú cho cả dự án).

const ROW_LABEL = "text-[12px] font-medium text-slate-500 sm:pt-px";
/** Nhờ PO đề xuất thêm / sửa được khi PO đã gửi đề xuất (hoặc dự án duyệt theo cách cũ) — khớp requestProjectPlanChanges. */
const ASKABLE: readonly PlanStatus[] = ["cho-duyet", "da-duyet"];

function statusHint(status: PlanStatus, pending: number, canReview: boolean, ownerName: string | null): string {
  if (status === "dang-len-plan") return "Agent PO đang đề xuất epic và việc cho các chỉ tiêu. Việc nào đề xuất xong sẽ chờ duyệt từng việc.";
  if (status === "can-sua") return "Agent PO đang đề xuất thêm / sửa theo góp ý.";
  if (pending === 0) return "Không có việc nào chờ duyệt. Việc người tạo luôn chạy bình thường, không cần duyệt.";
  if (canReview) return "Duyệt, góp ý hoặc bỏ từng việc PO đề xuất ở phần Kế hoạch bên dưới. Việc người tạo không cần duyệt.";
  return ownerName ? `Việc PO đề xuất đang chờ PIC ${ownerName} duyệt.` : "Việc PO đề xuất đang chờ admin duyệt.";
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[120px_minmax(0,1fr)] sm:gap-4">
      <dt className={ROW_LABEL}>{label}</dt>
      <dd className="min-w-0 text-[13px] text-slate-700">{children}</dd>
    </div>
  );
}

function CoverageSummary({ detail }: { detail: ProjectDetail }) {
  const coverage = planCoverage(detail.targets, detail.groups);
  if (coverage.total === 0) return <span className="text-slate-500">Dự án chưa đặt chỉ tiêu nào</span>;
  return (
    <div data-plan-coverage className="space-y-1">
      <p className="tabular-nums">
        <span className="font-semibold text-slate-900">
          {coverage.covered}/{coverage.total}
        </span>{" "}
        chỉ tiêu đã có Epic
      </p>
      {coverage.uncovered.length > 0 ? (
        <p data-plan-uncovered className="flex items-start gap-1.5 font-medium text-amber-800">
          <CircleAlert size={14} aria-hidden className="mt-0.5 shrink-0 text-amber-600" />
          <span className="min-w-0 break-words">Chưa có Epic: {coverage.uncovered.map((t) => `“${t.name}”`).join(", ")}</span>
        </p>
      ) : (
        <p className="flex items-center gap-1.5 text-emerald-800">
          <CircleCheck size={14} aria-hidden className="shrink-0 text-emerald-600" />
          Mọi chỉ tiêu đều có Epic phục vụ
        </p>
      )}
    </div>
  );
}

/** "N việc PO đề xuất chờ duyệt · M cần sửa" + link mở danh sách lọc "Chờ duyệt". */
function ReviewSummary({ detail, pending, needsChanges }: { detail: ProjectDetail; pending: number; needsChanges: number }) {
  const href = `${projectHref(detail.spaceId, detail.id)}?${PLAN_VIEW_PARAM}=${LIST_VIEW}&${PLAN_FILTER_PARAMS.origin}=cho-duyet`;
  if (pending === 0 && needsChanges === 0) return <span className="text-slate-500">Không có việc nào chờ duyệt</span>;
  return (
    <span data-plan-review-summary className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
      <span>
        <span className={cn("font-semibold", pending > 0 ? "text-amber-800" : "text-slate-900")}>{pending}</span> việc PO đề xuất chờ duyệt
        {needsChanges > 0 && (
          <>
            {" · "}
            <span className="font-semibold text-rose-700">{needsChanges}</span> cần sửa
          </>
        )}
      </span>
      {pending > 0 && (
        <Link href={href} scroll={false} className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline">
          <ListChecks size={14} aria-hidden />
          Xem việc chờ duyệt
        </Link>
      )}
    </span>
  );
}

function startHint(detail: ProjectDetail, ready: boolean): string {
  if (detail.planner) return "Agent PO đã nhận — sắp đọc File plan và các chỉ tiêu để đề xuất epic và việc; PIC (hoặc admin) duyệt từng việc.";
  if (detail.planners.length === 0) return "Space này chưa có Agent PO — vào Users → Agent AI → Cài đặt để thêm.";
  if (!ready) return "Tải File plan hoặc nhập chỉ tiêu trước, rồi bấm “Lên plan”.";
  return "Agent PO sẽ đọc File plan và các chỉ tiêu rồi đề xuất epic và việc; PIC (hoặc admin) duyệt từng việc.";
}

// Dự án chưa có plan: 1 nút "Lên plan" (giao cho Agent PO của space). Đã bấm mà PO chưa bắt đầu → báo đang chờ PO nhận.
function PlanStart({ detail }: { detail: ProjectDetail }) {
  const titleId = useId();
  const { busy, run } = useProjectAction();
  const ready = canAssignPlanner({ hasPlanFile: detail.planFile !== null, targetCount: detail.targets.length });
  const canStart = !detail.planner && detail.planners.length > 0 && ready;
  const start = () => run(() => startProjectPlan({ projectId: detail.id }), { ok: "Đã giao Agent PO lên plan", fail: "Không giao được Agent PO lên plan" });
  return (
    <section data-project-plan-start aria-labelledby={titleId} className={cn(CARD, "p-4 sm:p-5")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 id={titleId} className={BLOCK_TITLE}>
            Plan của dự án
          </h3>
          <p className="mt-1 text-[13px] text-slate-600">{startHint(detail, ready)}</p>
        </div>
        {!detail.planner && (
          <button type="button" data-plan-start disabled={!canStart || busy} onClick={() => void start()} className={SUBMIT_BUTTON}>
            <Sparkles size={14} aria-hidden />
            {busy ? "Đang giao…" : "Lên plan"}
          </button>
        )}
      </div>
    </section>
  );
}

export function ProjectPlanReview({ detail }: { detail: ProjectDetail }) {
  const titleId = useId();
  const [asking, setAsking] = useState(false);
  const { plan } = detail;
  if (plan.status === null) return detail.canEdit || detail.planner ? <PlanStart detail={detail} /> : null;
  const { pending, needsChanges } = planReviewCounts(detail.groups);
  const note = plan.note?.trim() ?? "";
  // Góp ý lần trước vẫn hiện khi Agent PO đang làm / đã gửi lại — người duyệt đối chiếu đã đủ chưa.
  const noteLabel = plan.status === "can-sua" ? "Góp ý đã gửi" : "Góp ý lần trước";
  const canAsk = plan.canReview && ASKABLE.includes(plan.status);

  return (
    <section data-project-plan-review={plan.status} aria-labelledby={titleId} className={cn(CARD, "p-4 sm:p-5")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 id={titleId} className={BLOCK_TITLE}>
              Plan của dự án
            </h3>
            <PlanStatusChip status={plan.status} pending={pending} needsChanges={needsChanges} />
          </div>
          <p className="mt-1 text-[13px] text-slate-600">{statusHint(plan.status, pending, plan.canReview, detail.owner?.name ?? null)}</p>
        </div>
        {canAsk && (
          <button type="button" data-plan-request-changes onClick={() => setAsking(true)} className={SECONDARY_BUTTON}>
            Nhờ PO đề xuất thêm / sửa
          </button>
        )}
      </div>
      <dl className="mt-4 space-y-3 border-t border-slate-100 pt-4">
        <Row label="Việc PO đề xuất">
          <ReviewSummary detail={detail} pending={pending} needsChanges={needsChanges} />
        </Row>
        <Row label="Chỉ tiêu">
          <CoverageSummary detail={detail} />
        </Row>
        <Row label="Epic và việc">
          {detail.groupCount === 0 ? (
            <span className="text-slate-500">Chưa có epic nào</span>
          ) : (
            <span className="tabular-nums">
              {detail.groupCount} epic · {detail.taskTotal} việc
              <span className="text-slate-500"> — xem ở phần Kế hoạch bên dưới</span>
            </span>
          )}
        </Row>
        {note && (
          <Row label={noteLabel}>
            <p data-plan-note className="whitespace-pre-wrap break-words leading-relaxed text-slate-800">
              {note}
            </p>
          </Row>
        )}
      </dl>
      {asking && <PlanChangesDialog projectId={detail.id} onClose={() => setAsking(false)} />}
    </section>
  );
}
