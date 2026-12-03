import { notFound } from "next/navigation";
import { getSprintDetail } from "@/actions/sprints";
import { SprintDetailView } from "@/components/spaces/sprint-detail/sprint-detail-view";

export default async function SprintDetailPage({ params }: { params: Promise<{ spaceId: string; sprintId: string }> }) {
  const { spaceId, sprintId } = await params;
  const sprint = await getSprintDetail(sprintId);
  // Sprint của space khác (sửa tay URL) → 404, không hiện chéo space.
  if (!sprint || sprint.spaceId !== spaceId) return notFound();
  return <SprintDetailView sprint={sprint} />;
}
