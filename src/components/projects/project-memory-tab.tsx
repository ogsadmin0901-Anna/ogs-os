"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { getProjectMemoryTree } from "@/actions/corp-memory";
import { MemoryBoard, type MemoryBoardScope } from "@/components/corp-memory/memory-board";
import { FOCUS } from "@/components/corp-memory/memory-ui";
import { MEMORY_PATH } from "@/lib/agent-training/hub";
import type { MemoryTreeNode } from "@/lib/corp-memory/model";
import { cn } from "@/lib/utils";
import { CARD } from "./project-ui";
import { useTranslations } from "next-intl";

// Tab "Bộ nhớ" của trang dự án: thư mục của dự án trong Bộ nhớ công ty (Users → Agent AI → Bộ nhớ) + thư mục con ("Họp", "Lưu trữ"…).
// Dùng lại nguyên bảng Bộ nhớ (components/corp-memory/memory-board.tsx) nhưng chỉ cây của dự án: xem file, thêm / sửa / lịch sử / tải lên /
// thư mục con / đổi tên / xoá như trang Bộ nhớ (file tự nạp vẫn chỉ đọc). Cây ban đầu nạp ở server (page.tsx, getProjectMemoryTree).

export function ProjectMemoryTab({
  projectId,
  initialRoot,
  onRootChange,
}: {
  projectId: string;
  initialRoot: MemoryTreeNode;
  /** Cây dự án vừa tải lại (sau thêm / sửa / xoá) — trang giữ lại cho số trên tab + lần mở tab sau. */
  onRootChange: (root: MemoryTreeNode) => void;
}) {
  const t = useTranslations("components.projects.projectMemoryTab");
  const [count, setCount] = useState(initialRoot.totalCount);

  const scope: MemoryBoardScope = {
    loadTree: async () => {
      const root = await getProjectMemoryTree(projectId);
      return root ? [root] : [];
    },
    onTreeChange: (tree) => {
      const root = tree[0];
      if (!root) return;
      setCount(root.totalCount);
      onRootChange(root);
    },
  };

  return (
    <section className={cn(CARD, "space-y-3 p-3 sm:p-4")} aria-label={t("boNhoCuaDuAn")}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <p className="min-w-0 max-w-prose text-[13px] text-slate-600">{t("taiLieuCuaDuAn")}</p>
        <Link
          href={`${MEMORY_PATH}?folder=${encodeURIComponent(initialRoot.id)}`}
          className={cn("inline-flex shrink-0 items-center gap-1 rounded text-[12px] font-medium text-blue-600 hover:text-blue-800 hover:underline", FOCUS)}
        >
          {t("moTrongBoNhoCong")}
          <ArrowUpRight size={13} aria-hidden />
        </Link>
      </div>
      {count === 0 && (
        <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-3 py-3 text-[13px] text-slate-600">
          <p className="font-medium text-slate-800">{t("duAnChuaCoFile")}</p>
          <p className="mt-1">{t("nhungThuSauTuVao", { value: t("autoItems") })}</p>
          <p className="mt-1">{t("banCungCoTheTu")}</p>
        </div>
      )}
      <MemoryBoard initialTree={[initialRoot]} initialFolderId={initialRoot.id} initialFileId={null} scope={scope} />
    </section>
  );
}
