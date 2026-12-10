"use client";

import { useMemo } from "react";
import { parseMarkdown } from "@/lib/agent-training/role-view";
import { MarkdownBlocks } from "@/components/agent-training/role-markdown";
import { useTranslations } from "next-intl";

// Nội dung .md đã định dạng: dùng lại bộ đọc Markdown của trang Kiến thức (parseMarkdown → thẻ React). Mọi chữ đi qua React (tự escape),
// không dùng HTML thô — "<script>" trong file hiện nguyên văn.

export function MemoryMarkdown({ content }: { content: string }) {
  const t = useTranslations("components.corpMemory.memoryMarkdown");
  const blocks = useMemo(() => parseMarkdown(content), [content]);
  if (!content.trim()) return <p className="text-[13px] italic text-slate-500">{t("fileTrong")}</p>;
  return (
    <div className="min-w-0 break-words">
      <MarkdownBlocks blocks={blocks} />
    </div>
  );
}
