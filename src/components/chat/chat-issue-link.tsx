"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { resolveChatIssueLink } from "@/actions/chat-issue-links";
import { useChatT } from "@/components/chat/chat-locale";
import { issueOpenHref } from "@/lib/chat/issue-key-model";

// Mã việc trong tin (OGS-37) — bấm: hỏi server rồi mở trang việc; không có quyền / không có việc → báo, ở lại kênh. Ctrl / Cmd / chuột
// giữa → để trình duyệt mở /chat/item/<mã> ở tab mới (trang đó tự chuyển tới việc hoặc báo lỗi).

export function ChatIssueLink({ code, text }: { code: string; text: string }) {
  const router = useRouter();
  const t = useChatT();
  const [busy, setBusy] = useState(false);

  const onClick = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const result = await resolveChatIssueLink(code);
      if (result.status === "ok") router.push(result.href);
      else toast.error(t(result.status === "forbidden" ? "issue.forbidden" : "issue.notFound"));
    } catch {
      toast.error(t("issue.failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <a
      href={issueOpenHref(code)}
      onClick={(e) => void onClick(e)}
      title={t("issue.open", { code })}
      data-issue-code={code}
      aria-busy={busy || undefined}
      className="rounded bg-[#E8F0EA] px-1 font-mono text-[12px] font-semibold text-[#1E3A2B] underline decoration-[#377301]/40 underline-offset-2 hover:decoration-[#377301]"
    >
      {text}
    </a>
  );
}
