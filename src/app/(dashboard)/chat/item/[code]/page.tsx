import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAuth } from "@/lib/require-auth";
import { resolveIssueCode } from "@/lib/chat/issue-link-server";
import { getChatT } from "@/lib/chat/chat-locale-server";

// Mở mã việc từ tin chat ở tab mới (OGS-37 — /chat/item/OGS-73, /chat/item/TASK-0042): có quyền → chuyển tới trang việc; không có quyền
// / không có việc → báo ngay trong khung Chat. Bấm thường trong tin dùng action (components/chat/chat-issue-link.tsx), không qua đây.

export default async function ChatIssuePage({ params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = await params;
  const session = await requireAuth();
  let code = raw;
  try {
    code = decodeURIComponent(raw);
  } catch {
    // giữ nguyên chuỗi gốc
  }
  const result = await resolveIssueCode(session, code.slice(0, 40));
  if (result.status === "ok") redirect(result.href);
  const t = await getChatT();
  return (
    <div role="alert" className="flex flex-1 items-center justify-center p-6" data-chat-issue={result.status}>
      <div className="max-w-sm text-center">
        <p className="font-mono text-[12px] font-semibold text-slate-400">{code.slice(0, 40)}</p>
        <h2 className="mt-1 text-[16px] font-semibold text-slate-800">
          {t(result.status === "forbidden" ? "issue.forbidden" : "issue.notFound")}
        </h2>
        <Link
          href="/chat"
          className="mt-4 inline-flex items-center rounded-md border border-slate-200 px-3 py-1.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50"
        >
          {t("issue.back")}
        </Link>
      </div>
    </div>
  );
}
