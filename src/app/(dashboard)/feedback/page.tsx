import { redirect } from "next/navigation";
import { requireAuth } from "@/lib/require-auth";
import { canAccessSpace } from "@/lib/authz";
import { findFeedbackSpace } from "@/lib/feedback-space";

/** Link cũ /feedback → tab Feedback của space phát triển (chỉ thành viên space đó / ADMIN). */
export default async function LegacyFeedbackPage({ searchParams }: { searchParams: Promise<{ selected?: string }> }) {
  const session = await requireAuth().catch(() => null);
  if (!session) redirect("/login");
  const space = await findFeedbackSpace();
  if (!space || !(await canAccessSpace(session, space.id))) redirect("/calendar");
  const { selected } = await searchParams;
  redirect(`/spaces/${space.id}/feedback${typeof selected === "string" && selected ? `?selected=${encodeURIComponent(selected)}` : ""}`);
}
