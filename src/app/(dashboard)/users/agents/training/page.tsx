import { redirect } from "next/navigation";
import { legacyTrainingHref } from "@/lib/agent-training/hub";

// Đường dẫn cũ (tab Training / Hồ sơ vai) → trang Kiến thức của Users → Agent AI, giữ bộ lọc (lib/agent-training/hub.ts).

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function LegacyTrainingPage({ searchParams }: { searchParams: SearchParams }) {
  redirect(legacyTrainingHref(await searchParams));
}
