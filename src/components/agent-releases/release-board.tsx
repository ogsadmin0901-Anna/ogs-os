"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { formatDate } from "@/lib/format-date";
import { cn } from "@/lib/utils";
import { FOCUS, SECONDARY_BUTTON } from "@/components/agent-training/training-ui";
import { markRepoReleased, type PendingReleaseGroupView } from "@/actions/release-pending";
import { ReleaseDialog } from "./release-dialog";

// Tab "Chờ phát hành" của Users → Agent AI: mỗi repo 1 khối phẳng (như tab Repo) — việc đã gộp chưa lên production (gộp mới trước) + nút
// "Đã phát hành bản này". arena-qms tự báo khi chạy deploy-prod.sh; repo khác (app điện thoại, web khách…) bấm tay ở đây.

interface ReleaseBoardProps {
  groups: PendingReleaseGroupView[];
}

const SOURCE_LABEL: Record<string, string> = { deploy: "tự báo khi deploy", manual: "bấm tay" };

export function ReleaseBoard({ groups }: ReleaseBoardProps) {
  const router = useRouter();
  const [open, setOpen] = useState<PendingReleaseGroupView | null>(null);

  async function confirm(group: PendingReleaseGroupView, upTo: string | null, ref: string) {
    const result = await markRepoReleased({ repoKey: group.repoKey, upTo, ref });
    const doneText = result.done.length > 0 ? ` — ${result.done.length} việc chuyển Done` : "";
    const waitText = result.waiting.length > 0 ? ` · ${result.waiting.length} việc còn chờ repo khác / bước sau gộp` : "";
    toast.success(`Đã ghi phát hành ${group.repoName ?? group.repoKey}${doneText}${waitText}`);
    setOpen(null);
    router.refresh();
  }

  if (groups.length === 0) {
    return (
      <section aria-labelledby="release-empty-title" className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
        <h2 id="release-empty-title" className="text-[15px] font-semibold text-slate-900">
          Không có việc nào chờ phát hành
        </h2>
        <p className="mx-auto mt-1 max-w-lg text-[13px] text-slate-600">
          Agent gộp code xong thì việc nằm ở đây tới khi bản đó lên production. Ogs OS tự báo khi deploy; repo khác bấm “Đã phát hành
          bản này”.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <div className="max-w-3xl space-y-1 rounded-xl border border-slate-200 bg-white p-4 text-[13px] text-slate-600">
        <p className="font-medium text-slate-800">Done = đã lên production cho khách dùng</p>
        <p>
          Agent gộp code vào nhánh dev thì việc ở giai đoạn “Chờ phát hành”. Khi repo được phát hành, việc gộp trước lúc đó tự chuyển Done
          (người phụ trách nhận thông báo). Việc đụng nhiều repo chỉ Done khi mọi repo đã phát hành.
        </p>
      </div>
      {groups.map((group) => (
        <RepoGroup key={group.repoKey} group={group} onRelease={() => setOpen(group)} />
      ))}
      {open && <ReleaseDialog key={open.repoKey} group={open} onClose={() => setOpen(null)} onConfirm={(upTo, ref) => confirm(open, upTo, ref)} />}
    </div>
  );
}

function RepoGroup({ group, onRelease }: { group: PendingReleaseGroupView; onRelease: () => void }) {
  const headingId = `release-${group.repoKey}`;
  return (
    <section aria-labelledby={headingId} className="rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <div className="min-w-0">
          <h2 id={headingId} className="flex flex-wrap items-baseline gap-x-2 text-[14px] font-semibold text-slate-900">
            {group.repoName ?? group.repoKey}
            <code className="font-mono text-[11px] font-normal text-slate-500">{group.repoKey}</code>
            <span className="rounded-full border border-orange-200 bg-orange-50 px-2 py-px text-[11px] font-semibold text-orange-700">
              {group.items.length} việc chờ
            </span>
          </h2>
          <p className="text-[12px] text-slate-500">
            {group.lastRelease
              ? `Phát hành gần nhất: ${formatDate(group.lastRelease.releasedAt)}${group.lastRelease.ref ? ` · ${group.lastRelease.ref}` : ""} (${SOURCE_LABEL[group.lastRelease.source] ?? group.lastRelease.source})`
              : "Chưa ghi lần phát hành nào"}
          </p>
        </div>
        <button type="button" className={SECONDARY_BUTTON} onClick={onRelease}>
          Đã phát hành bản này
        </button>
      </div>
      <ul className="divide-y divide-slate-100">
        {group.items.map((item) => (
          <li key={item.workItemId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-[13px] hover:bg-slate-50">
            {item.code && <span className="font-mono text-[11px] font-semibold text-slate-500">{item.code}</span>}
            {item.href ? (
              <Link href={item.href} className={cn("min-w-0 flex-1 truncate font-medium text-slate-800 hover:text-blue-700 hover:underline", FOCUS, "rounded")}>
                {item.title}
              </Link>
            ) : (
              <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{item.title}</span>
            )}
            {item.stageLabel && item.stageLabel !== "Chờ phát hành" && (
              <span title="Việc chưa tới bước Xong — phát hành rồi vẫn chờ bước này xong mới Done" className="rounded-full border border-violet-200 bg-violet-50 px-2 py-px text-[11px] font-semibold text-violet-700">
                {item.stageLabel}
              </span>
            )}
            <span className="text-[12px] text-slate-500">Gộp {formatDate(item.mergedAt)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
