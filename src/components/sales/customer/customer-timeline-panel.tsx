"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { getCustomerFollowUps, updateCustomerActivity, type CustomerActivityItem } from "@/actions/crm-customer-activities";
import { getCustomerTimeline, type CustomerEvent, type CustomerTimelineFilter } from "@/actions/crm-customer-timeline";
import { Icon } from "@/components/sales/customer/customer-icons";
import { BTN_OUTLINE, CARD, FOCUS_RING } from "@/components/sales/customer/customer-ui";
import { FeedSkeleton } from "@/components/sales/customer/customer-skeletons";
import { requestCompose } from "@/components/sales/customer/composer-bus";
import type { ComposerMode } from "@/components/sales/customer/customer-tabs";
import { TimelineComposer } from "@/components/sales/customer/timeline-composer";
import { TimelineFeed } from "@/components/sales/customer/timeline-feed";
import { TIMELINE_FILTERS } from "@/components/sales/customer/timeline-meta";
import { TimelineTodos } from "@/components/sales/customer/timeline-todos";
import { actionErrorMessage } from "@/lib/action-error";

// Tab "Dòng thời gian" (mặc định): khung soạn → việc cần làm (ghim) → chip lọc → lịch sử. Lọc ở server
// (getCustomerTimeline(filter)); "Xem thêm" nạp thêm 30. Ghi xong → nạp lại lịch sử + việc cần làm, refresh số đếm.

const STEP = 30;

interface CustomerTimelinePanelProps {
  spaceId: string;
  customerId: string;
  today: string;
  meId: string;
  members: { id: string; name: string; avatarUrl?: string | null }[];
  deals: { id: string; label: string }[];
  /** Ghi hoạt động / việc cần làm (quyền sửa khách này) và bình luận ("comment.create") — ẩn khung soạn tương ứng. */
  canWrite: boolean;
  canComment: boolean;
  initialTimeline: { items: CustomerEvent[]; hasMore: boolean };
  initialFollowUps: CustomerActivityItem[];
  initialMode?: ComposerMode | null;
}

const EMPTY_TEXT: Record<CustomerTimelineFilter, { text: string; mode?: ComposerMode; action?: string }> = {
  all: { text: "Chưa có tương tác nào với khách này.", mode: "activity", action: "Ghi hoạt động đầu tiên" },
  activity: { text: "Chưa ghi hoạt động nào (gọi, gặp, email…).", mode: "activity", action: "Ghi hoạt động" },
  comment: { text: "Chưa có bình luận nào về khách này.", mode: "comment", action: "Viết bình luận" },
  deal: { text: "Khách chưa có deal nào." },
  change: { text: "Chưa có thay đổi thông tin nào được ghi lại." },
};

export function CustomerTimelinePanel({ spaceId, customerId, today, meId, members, deals, canWrite, canComment, initialTimeline, initialFollowUps, initialMode }: CustomerTimelinePanelProps) {
  const router = useRouter();
  const [filter, setFilter] = useState<CustomerTimelineFilter>("all");
  const [feed, setFeed] = useState(initialTimeline);
  const [loading, setLoading] = useState<"filter" | "more" | null>(null);
  const [followUps, setFollowUps] = useState(initialFollowUps);
  const [completing, setCompleting] = useState<ReadonlySet<string>>(() => new Set());
  const reqRef = useRef(0);
  const mentionNames = members.map((m) => m.name);
  const filters = TIMELINE_FILTERS;
  const modes: ComposerMode[] = [...(canComment ? (["comment"] as const) : []), ...(canWrite ? (["activity", "todo"] as const) : [])];

  async function loadFeed(nextFilter: CustomerTimelineFilter, limit: number, mode: "filter" | "more") {
    const req = ++reqRef.current;
    setLoading(mode);
    try {
      const res = await getCustomerTimeline(spaceId, customerId, limit, nextFilter);
      if (req === reqRef.current) setFeed(res);
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không tải được dòng thời gian"));
    } finally {
      if (req === reqRef.current) setLoading(null);
    }
  }

  async function reloadFollowUps() {
    try {
      setFollowUps(await getCustomerFollowUps({ customerId }));
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không tải được việc cần làm"));
    }
  }

  function pickFilter(f: CustomerTimelineFilter) {
    if (f === filter && loading !== "filter") return;
    setFilter(f);
    void loadFeed(f, STEP, "filter");
  }

  function onPosted(kind: ComposerMode) {
    const shows = filter === "all" || (kind === "comment" ? filter === "comment" : filter === "activity");
    const nextFilter = shows ? filter : "all";
    if (!shows) setFilter("all");
    void loadFeed(nextFilter, Math.max(STEP, feed.items.length + 1), "filter");
    if (kind !== "comment") void reloadFollowUps();
    router.refresh();
  }

  async function toggleTodo(item: CustomerActivityItem) {
    // Tick → hiện đã xong (gạch ngang) ngay; server lưu xong mới rời khối. Lỗi → bỏ tick.
    setCompleting((ids) => new Set(ids).add(item.id));
    try {
      await updateCustomerActivity(item.id, { followUpDone: true });
      setFollowUps((list) => list.filter((i) => i.id !== item.id));
      toast.success("Đã xong việc", { description: item.followUpNote ?? undefined });
      router.refresh();
      if (filter === "all" || filter === "activity") void loadFeed(filter, Math.max(STEP, feed.items.length), "filter");
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không đánh dấu xong được"));
    } finally {
      setCompleting((ids) => {
        const next = new Set(ids);
        next.delete(item.id);
        return next;
      });
    }
  }

  const empty = EMPTY_TEXT[filter];
  return (
    <div className="space-y-3">
      <TimelineComposer modes={modes} customerId={customerId} meId={meId} today={today} members={members} deals={deals} initialMode={initialMode} onPosted={onPosted} />
      <TimelineTodos items={followUps} completing={completing} today={today} meId={meId} onToggle={toggleTodo} onAdd={canWrite ? () => requestCompose("todo") : undefined} />

      <div className="flex flex-wrap items-center gap-1.5 pt-1" role="group" aria-label="Lọc dòng thời gian">
        {filters.map((f) => {
          const active = f.key === filter;
          return (
            <button
              key={f.key}
              type="button"
              aria-pressed={active}
              onClick={() => pickFilter(f.key)}
              className={`h-7 rounded-full border px-3 text-[12px] font-semibold transition-colors ${FOCUS_RING} ${
                active ? "border-slate-800 bg-slate-800 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900"
              }`}
            >
              {f.label}
            </button>
          );
        })}
        {loading === "filter" && <span className="ml-1 text-[12px] text-slate-600" role="status">Đang tải…</span>}
      </div>

      <div aria-busy={loading === "filter"} className={`transition-opacity ${loading === "filter" ? "opacity-60" : ""}`}>
        {feed.items.length === 0 ? (
          loading === "filter" ? (
            <FeedSkeleton />
          ) : (
            <div className={`${CARD} flex flex-col items-center gap-2 px-6 py-10 text-center`}>
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                <Icon name="history" size={18} />
              </span>
              <p className="text-[13px] text-slate-600">{empty.text}</p>
              {empty.mode && modes.includes(empty.mode) && (
                <button type="button" onClick={() => requestCompose(empty.mode!)} className={BTN_OUTLINE}>
                  {empty.action}
                </button>
              )}
            </div>
          )
        ) : (
          <TimelineFeed items={feed.items} today={today} mentionNames={mentionNames} />
        )}
      </div>

      {feed.hasMore && (
        <div className="flex justify-center pl-11 pt-1">
          <button type="button" onClick={() => void loadFeed(filter, feed.items.length + STEP, "more")} disabled={loading !== null} className={BTN_OUTLINE}>
            {loading === "more" ? "Đang tải…" : "Xem thêm hoạt động cũ hơn"}
          </button>
        </div>
      )}
    </div>
  );
}
