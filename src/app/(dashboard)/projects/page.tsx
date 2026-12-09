import { SpaceEntry } from "@/components/os/space-entry";

// 02 Dự án & Công việc (OGS-71): người không thuộc space dự án nào → "Chưa có space"; có space → chọn space.
export default function ProjectsEntryPage() {
  return <SpaceEntry navKey="projects" />;
}
