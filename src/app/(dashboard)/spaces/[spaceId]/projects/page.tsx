import { unstable_rethrow } from "next/navigation";
import { listProjects } from "@/actions/projects";
import { ProjectList } from "@/components/projects/project-list";
import { ProjectsNotice } from "@/components/projects/projects-notice";
import { ActionError } from "@/lib/action-error";
import type { ProjectListData } from "@/lib/projects/types";
import { getTranslations } from "next-intl/server";

// Tab "Projects" của space Scrum: dự án gom theo sản phẩm (docs/superpowers/specs/2026-11-05-space-projects-design.md), lọc / chọn
// cách nhóm qua URL ?scope=&pic=&member=&product=&groupBy= (EXC-1401; ?scope EXC-1758; ?member EXC-1891 — mặc định ô PIC = người xem, ?scope=all = bỏ chọn — src/lib/projects/list-view.ts).
// Layout space đã chặn người ngoài; action tự kiểm quyền (layout + page render song song).

// OGS-63: bộ lọc do danh sách đọc thẳng từ URL đang có (useUrlState) → Back / Forward / copy link luôn đúng danh sách.
export default async function SpaceProjectsPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const t = await getTranslations("app.dashboard.spaces.spaceId.projects.page");
  const { spaceId } = await params;
  let data: ProjectListData;
  try {
    data = await listProjects({ spaceId });
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof ActionError) return <ProjectsNotice title={t("khongMoDuocDanhSach")} message={err.message} />;
    throw err;
  }
  return (
    <section aria-label={t("projects")}>
      <ProjectList data={data} />
    </section>
  );
}
