import { redirect } from "next/navigation";
import { ensureDefaultSheet, ensureSaleFunnelSheet } from "@/actions/sheets";
import { requireAuth } from "@/lib/require-auth";

export default async function SheetsPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const session = await requireAuth();

  // Ensure default sheet exists
  const defaultSheet = await ensureDefaultSheet(spaceId, session.user.id);
  // Space CRM: mở thẳng sheet "Sale Funnel" (deal, kiểu Jira Sheets).
  const saleFunnelId = await ensureSaleFunnelSheet(spaceId);

  redirect(`/spaces/${spaceId}/sheets/${saleFunnelId ?? defaultSheet.id}`);
}
