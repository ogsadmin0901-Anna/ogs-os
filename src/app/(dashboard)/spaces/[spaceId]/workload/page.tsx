import { unstable_rethrow } from "next/navigation";
import { getWorkloadFilterOptions, type WorkloadFilterOptions } from "@/actions/workload";
import { ProjectsNotice } from "@/components/projects/projects-notice";
import { WorkloadView } from "@/components/projects/workload/workload-view";
import { ActionError } from "@/lib/action-error";

// Tab "Workload" của space Scrum (OGS-79, spec 02.4): tải việc theo PIC + năng lực tuần. Bảng tải bằng action trên trình duyệt (đổi bộ
// lọc tính lại); trang chỉ nạp ô lọc + cờ sửa năng lực. Layout space đã chặn người ngoài; action tự kiểm quyền.
export default async function SpaceWorkloadPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  let options: WorkloadFilterOptions;
  try {
    options = await getWorkloadFilterOptions(spaceId);
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof ActionError) return <ProjectsNotice title="Không mở được Workload" message={err.message} />;
    throw err;
  }
  return (
    <section aria-label="Workload">
      <WorkloadView spaceId={spaceId} options={options} />
    </section>
  );
}
