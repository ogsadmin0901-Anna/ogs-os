"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { SidePanel } from "@/components/side-panel";
import { getUsageFailures, type UsageFailure, type UsageFailureList } from "@/actions/agent-usage";
import { actionErrorMessage } from "@/lib/action-error";
import { USAGE_RANGE_LABEL, type UsageRange } from "@/lib/agent/usage-model";
import { FOCUS } from "@/components/agent-training/training-ui";
import { formatUsageStamp } from "@/components/agent-usage/usage-format";

// Bấm "x lỗi" ở tab Mức dùng → panel (SidePanel, portal ra body) liệt kê từng request lỗi trong kỳ, mới nhất trước, tối đa 50: giờ, mã
// việc (→ trang việc nếu tra được), bước, lý do bộ chạy gửi. Nạp khi mở (getUsageFailures — chỉ đọc, chỉ ADMIN).

/** Phạm vi xem lỗi: userId null = mọi agent; agentName null = mọi bản chạy của bot. */
export interface UsageFailureScope {
  userId: string | null;
  agentName: string | null;
  title: string;
}

interface UsageFailuresPanelProps {
  /** null = đóng. */
  scope: UsageFailureScope | null;
  range: UsageRange;
  onClose: () => void;
}

export function UsageFailuresPanel({ scope, range, onClose }: UsageFailuresPanelProps) {
  return (
    <SidePanel
      open={scope !== null}
      onClose={onClose}
      title={scope ? `Request lỗi · ${scope.title}` : "Request lỗi"}
      headerExtra={<span className="text-[12px] text-slate-500">{USAGE_RANGE_LABEL[range]}</span>}
      width="w-full sm:w-[640px]"
    >
      {scope && <FailuresBody key={`${scope.userId ?? "*"}/${scope.agentName ?? ""}/${range}`} scope={scope} range={range} />}
    </SidePanel>
  );
}

function FailuresBody({ scope, range }: { scope: UsageFailureScope; range: UsageRange }) {
  const [list, setList] = useState<UsageFailureList | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getUsageFailures({ userId: scope.userId, agentName: scope.agentName, range }).then(
      (d) => !cancelled && setList(d),
      (err: unknown) => !cancelled && setError(actionErrorMessage(err, "Không tải được danh sách request lỗi, thử lại")),
    );
    return () => {
      cancelled = true;
    };
  }, [scope.userId, scope.agentName, range]);

  if (error) {
    return (
      <p role="alert" className="px-1 py-6 text-center text-[13px] text-red-600">
        {error}
      </p>
    );
  }
  if (!list) {
    return (
      <div className="space-y-2 px-1 py-2" aria-busy="true" aria-label="Đang tải">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-12 animate-pulse rounded-lg bg-slate-100" />
        ))}
      </div>
    );
  }
  if (list.items.length === 0) return <p className="px-1 py-6 text-center text-[13px] text-slate-500">Không có request lỗi nào trong kỳ này.</p>;
  const showBot = scope.userId === null;
  return (
    <div className="pb-4">
      <p className="px-1 pb-2 text-[12px] text-slate-500">
        {list.total > list.items.length ? `${list.items.length} request lỗi mới nhất / ${list.total}` : `${list.total} request lỗi`}, mới nhất trước.
      </p>
      <ol className="divide-y divide-slate-100 border-y border-slate-100">
        {list.items.map((f) => (
          <FailureRow key={f.id} failure={f} showBot={showBot} />
        ))}
      </ol>
    </div>
  );
}

function FailureRow({ failure: f, showBot }: { failure: UsageFailure; showBot: boolean }) {
  return (
    <li className="px-1 py-2 text-[13px]">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <time dateTime={f.at} className="shrink-0 tabular-nums text-slate-500">
          {formatUsageStamp(f.at)}
        </time>
        {f.taskCode ? (
          f.taskHref ? (
            <Link href={f.taskHref} className={`shrink-0 rounded font-semibold text-blue-700 hover:underline ${FOCUS}`}>
              {f.taskCode}
            </Link>
          ) : (
            <span className="shrink-0 font-semibold text-slate-700">{f.taskCode}</span>
          )
        ) : (
          <span className="shrink-0 text-slate-400">Không gắn việc</span>
        )}
        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-px text-[12px] text-slate-600">{f.step}</span>
        <span className="min-w-0 truncate text-[12px] text-slate-500">{showBot ? `${f.botName} · ${f.agentName}` : f.agentName}</span>
      </div>
      {f.error ? (
        <p className="mt-1 whitespace-pre-wrap break-words text-red-700">{f.error}</p>
      ) : (
        <p className="mt-1 italic text-slate-400">Không ghi lý do (bản cũ của bộ chạy)</p>
      )}
    </li>
  );
}
