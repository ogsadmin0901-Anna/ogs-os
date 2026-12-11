import type { ReactNode } from "react";
import { getSprints } from "@/actions/sprints";
import { getWorkItems } from "@/actions/work-items";
import { SprintBurndown } from "@/components/charts/sprint-burndown";
import { VelocityChart } from "@/components/charts/velocity-chart";
import { CumulativeFlow } from "@/components/charts/cumulative-flow";
import { getTranslations } from "next-intl/server";

// Biểu đồ sprint (burndown, velocity, cumulative flow) — server component. Dùng ở tab Reports của space Scrum
// (/spaces/<id>/reports) và view "Công việc" của Dashboard space CRM (/spaces/<id>/dashboard?view=work).

/** `heading` = tiêu đề riêng của trang (Scrum); Dashboard CRM đã có khung tiêu đề riêng. */
export async function WorkReports({
  spaceId,
  spaceName,
  heading = true,
  notice,
}: {
  spaceId: string;
  spaceName?: string;
  heading?: boolean;
  notice?: ReactNode;
}) {
  const t = await getTranslations("components.charts.workReports");
  const [sprints, workItems] = await Promise.all([getSprints(spaceId), getWorkItems({ spaceId, excludeEpics: true })]);

  // Velocity — committed vs completed per completed sprint
  const velocityData = sprints
    .filter((s) => s.status === "COMPLETED")
    .slice(-10)
    .map((s) => {
      const committed = s.workItems.reduce((sum, w) => sum + (w.points ?? 0), 0);
      const completed = s.workItems.filter((w) => w.status === "DONE").reduce((sum, w) => sum + (w.points ?? 0), 0);
      return { name: s.name, committed, completed };
    });

  // Active sprint burndown — use current ACTIVE sprint
  const activeSprint = sprints.find((s) => s.status === "ACTIVE");
  const burndownTotal = activeSprint ? activeSprint.workItems.reduce((sum, w) => sum + (w.points ?? 0), 0) : 0;
  const burndownDaily = activeSprint
    ? [{ date: activeSprint.startDate ?? new Date(), remaining: burndownTotal }]
    : [];

  // CFD — synthesize last 14 days from current workItems (approximation without daily snapshots)
  const cfdStatuses = [
    { key: "TODO", label: t("toDo"), color: "#94a3b8" },
    { key: "IN_PROGRESS", label: t("inProgress"), color: "var(--brand-500)" },
    { key: "DONE", label: t("done"), color: "#22c55e" },
  ];
  const cfdData: { date: Date; counts: Record<string, number> }[] = [];
  const today = new Date();
  for (let i = 13; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 86400000);
    const counts: Record<string, number> = { TODO: 0, IN_PROGRESS: 0, DONE: 0 };
    for (const w of workItems) {
      // Việc Hủy không thuộc dòng chảy công việc — không tính là To Do (OGS-84).
      if (w.status === "CANCELLED") continue;
      const created = new Date(w.createdAt);
      if (created <= d) {
        const status = w.status === "DONE" ? "DONE" : w.status === "IN_PROGRESS" ? "IN_PROGRESS" : "TODO";
        counts[status] = (counts[status] ?? 0) + 1;
      }
    }
    cfdData.push({ date: d, counts });
  }

  return (
    <div className="space-y-4">
      {heading && (
        <div>
          <h1 className="text-[20px] font-bold text-slate-900">{t("reports", { spaceName: spaceName ?? "" })}</h1>
          <p className="text-[13px] text-slate-500 mt-1">{t("sprintBurndownVelocityCumulative")}</p>
        </div>
      )}

      {notice}

      {activeSprint && burndownTotal > 0 && (
        <SprintBurndown
          sprintName={activeSprint.name}
          startDate={activeSprint.startDate ?? new Date()}
          endDate={activeSprint.endDate ?? new Date(Date.now() + 14 * 86400000)}
          totalPoints={burndownTotal}
          dailyRemaining={burndownDaily}
        />
      )}

      <VelocityChart sprints={velocityData} />

      <CumulativeFlow data={cfdData} statuses={cfdStatuses} />
    </div>
  );
}
