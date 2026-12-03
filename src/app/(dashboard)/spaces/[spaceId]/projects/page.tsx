import { unstable_rethrow } from "next/navigation";
import { listProjects } from "@/actions/projects";
import { ProjectList } from "@/components/projects/project-list";
import { ProjectsNotice } from "@/components/projects/projects-notice";
import { ActionError } from "@/lib/action-error";
import type { ProjectListData } from "@/lib/projects/types";

// Tab "Projects" của space Scrum: dự án gom theo sản phẩm (docs/superpowers/specs/2026-11-05-space-projects-design.md), lọc / chọn
// cách nhóm qua URL ?scope=&pic=&member=&product=&groupBy= (EXC-1401; ?scope EXC-1758; ?member EXC-1891 — mặc định ô PIC = người xem, ?scope=all = bỏ chọn — src/lib/projects/list-view.ts).
// Layout space đã chặn người ngoài; action tự kiểm quyền (layout + page render song song).

export default async function SpaceProjectsPage({
  params,
  searchParams,
}: {
  params: Promise<{ spaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ spaceId }, sp] = await Promise.all([params, searchParams]);
  let data: ProjectListData;
  try {
    data = await listProjects({ spaceId });
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof ActionError) return <ProjectsNotice title="Không mở được danh sách dự án" message={err.message} />;
    throw err;
  }
  return (
    <section aria-label="Projects">
      <ProjectList data={data} searchParams={{ scope: sp.scope, pic: sp.pic, member: sp.member, product: sp.product, groupBy: sp.groupBy }} />
    </section>
  );
}
