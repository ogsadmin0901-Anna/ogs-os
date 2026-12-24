import { PipelineSection } from "@/components/spaces/pipeline-section";

// Trang Phễu bán hàng của space CRM — nội dung dùng chung với tab "Tình trạng" của màn Khách hàng (OGS-247).
export default async function PipelinePage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  return <PipelineSection spaceId={spaceId} />;
}
