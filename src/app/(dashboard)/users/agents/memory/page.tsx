import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { requireAuth } from "@/lib/require-auth";
import { isSystemAdmin } from "@/lib/permissions";
import { getMemoryTree } from "@/actions/corp-memory";
import { flattenTree } from "@/lib/corp-memory/model";
import { AgentsTabs } from "@/components/agents/agents-tabs";
import { MemoryBoard } from "@/components/corp-memory/memory-board";

// Users → Agent AI → Bộ nhớ (spec docs/superpowers/specs/2026-11-18-corp-memory-design.md): cây Công ty → Sản phẩm → Dự án, file .md người
// viết + file tự nạp (họp, check-in, bài học, file plan) + file agent ghi. Agent đọc qua GET /api/agent/v1/memory/corp?task=.
// Mọi người đăng nhập xem / sửa được (có lịch sử); bot không. ?folder=<id>&file=<id> = thư mục / file đang mở.

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const first = (v: string | string[] | undefined): string | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

export default async function AgentMemoryPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const me = await requireAuth();
  if (me.user.role === "SYSTEM") redirect("/");

  const params = await searchParams;
  const tree = await getMemoryTree();
  const ids = new Set(flattenTree(tree).map((n) => n.id));
  const folder = first(params.folder);
  const file = first(params.file);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {/* OGS-321: tiêu đề "Agent AI" do khung chung in — trang chỉ giữ dòng mô tả + tab. */}
        <p data-page-subtitle className="text-gray-500">Bộ nhớ công ty: thông tin chung, từng sản phẩm, từng dự án — agent đọc khi làm việc.</p>
        <AgentsTabs isAdmin={isSystemAdmin(me)} />
      </div>
      <MemoryBoard
        initialTree={tree}
        initialFolderId={folder && ids.has(folder) ? folder : (tree[0]?.id ?? null)}
        initialFileId={file && /^[a-z0-9-]{1,40}$/i.test(file) ? file : null}
      />
    </div>
  );
}
