"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { ChevronDown, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import { getTaskBatchProgress, type TaskBatchProgress as Progress } from "@/actions/task-batch";
import { OptionAvatar } from "@/components/ui/person-option";
import { isWorkStatus, statusBadge } from "@/lib/work-item-status";
import { workItemHref } from "@/lib/search/global-search-model";
import { cn } from "@/lib/utils";

// OGS-370 — dòng "Đợt giao: 3/5 xong" trong chi tiết việc thuộc 1 đợt Giao đồng loạt; bấm vào ra danh sách người + trạng thái từng việc
// (chỉ việc người xem được phép thấy — máy chủ lọc). Việc không thuộc đợt → không vẽ gì. Dùng ở: chi tiết việc trong Không gian (panel +
// trang), drawer "Việc của tôi", popup việc trên Lịch, chi tiết việc trên điện thoại. `refreshKey` đổi (vd trạng thái) → hỏi lại.

export function TaskBatchProgress({ workItemId, refreshKey, className }: { workItemId: string; refreshKey?: string; className?: string }) {
  const t = useTranslations("components.taskBatch.progress");
  const tStatus = useTranslations("common.workStatus");
  const [data, setData] = useState<Progress | null>(null);
  const [open, setOpen] = useState(false);
  const listId = useId();

  useEffect(() => {
    let alive = true;
    getTaskBatchProgress(workItemId)
      .then((d) => alive && setData(d))
      .catch(() => alive && setData(null));
    return () => {
      alive = false;
    };
  }, [workItemId, refreshKey]);

  if (!data) return null;
  const hidden = data.total - data.items.length;
  return (
    <div className={cn("rounded-lg border border-slate-200 bg-white text-[13px]", className)} data-task-batch={data.batchId}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-10 w-full items-center gap-2 px-3 py-2 text-left font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500"
      >
        <Users size={14} className="shrink-0 text-slate-500" aria-hidden />
        <span className="flex-1" data-task-batch-summary>
          {t("dong", { done: data.done, total: data.total })}
        </span>
        <ChevronDown size={14} className={cn("shrink-0 text-slate-400 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div id={listId} className="border-t border-slate-100 px-3 py-2">
          {data.items.length === 0 ? (
            <p className="py-1 text-slate-500">{t("khongXemDuoc")}</p>
          ) : (
            <ul className="space-y-1.5" data-task-batch-list>
              {data.items.map((item) => (
                <li key={item.id} className="flex min-w-0 items-center gap-2">
                  <OptionAvatar name={item.assignee?.name ?? "?"} avatarUrl={item.assignee?.avatarUrl ?? null} />
                  <span className={cn("min-w-0 flex-1 truncate", item.current && "font-semibold")}>
                    {item.assignee?.name ?? t("chuaGiao")}
                    {item.current && <span className="ml-1 font-normal text-slate-500">{t("viecNay")}</span>}
                  </span>
                  <Link href={workItemHref(item.spaceId, item.id)} className="shrink-0 font-mono text-[12px] text-slate-500 hover:text-blue-600 hover:underline">
                    {item.code}
                  </Link>
                  <span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold", statusBadge(item.status))} data-task-batch-status={item.status}>
                    {isWorkStatus(item.status) ? tStatus(item.status) : item.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {hidden > 0 && <p className="mt-1.5 text-[12px] text-slate-500">{t("anBot", { n: hidden })}</p>}
        </div>
      )}
    </div>
  );
}
