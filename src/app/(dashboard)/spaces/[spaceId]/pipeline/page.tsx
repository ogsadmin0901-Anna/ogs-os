import { PipelineSection } from "@/components/spaces/pipeline-section";

// Trang Tình trạng KH (tên cũ Phễu bán hàng, OGS-276; đường dẫn /pipeline giữ nguyên) của space CRM — nội dung dùng chung với tab "Tình trạng" của màn Khách hàng (OGS-247).
export default async function PipelinePage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  return <PipelineSection spaceId={spaceId} />;
}
