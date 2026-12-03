import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getLiveBoard } from "@/actions/agent-live";
import { LiveBoard } from "@/components/agent-live/live-board";

// "Agent đang làm gì" (docs/superpowers/specs/2026-11-17-agent-live-board-design.md): bảng điều khiển trực tiếp các agent AI — mọi
// người đăng nhập xem được (chỉ đọc). Lưu ý: matcher middleware bỏ qua đường /agents/ (ảnh tĩnh public/agents/*.svg) → trang tự kiểm
// đăng nhập ở đây + layout (dashboard).

export const metadata: Metadata = { title: "Agent Control" };

export default async function AgentLivePage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  return <LiveBoard initial={await getLiveBoard()} />;
}
