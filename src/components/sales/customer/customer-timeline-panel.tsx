"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { getCustomerFollowUps, updateCustomerActivity, type CustomerActivityItem } from "@/actions/crm-customer-activities";
import { getCustomerTimeline, type CustomerEvent, type CustomerTimelineFilter } from "@/actions/crm-customer-timeline";
import { Icon } from "@/components/sales/customer/customer-icons";
import { BTN_OUTLINE, BTN_SOLID, CARD, FOCUS_RING } from "@/components/sales/customer/customer-ui";
import { FeedSkeleton } from "@/components/sales/customer/customer-skeletons";
import { requestCompose } from "@/components/sales/customer/composer-bus";
import type { ComposerMode } from "@/components/sales/customer/customer-tabs";
import { TimelineComposer } from "@/components/sales/customer/timeline-composer";
import { TimelineFeed } from "@/components/sales/customer/timeline-feed";
import { TIMELINE_FILTERS } from "@/components/sales/customer/timeline-meta";
import { TimelineTodos } from "@/components/sales/customer/timeline-todos";
import { InteractionDialog } from "@/components/sales/customer/customer-interaction-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Tab "Dòng thời gian" (mặc định): khung soạn → việc cần làm (ghim) → chip lọc + nút "Thêm tương tác" → lịch sử. Lọc ở server
// (getCustomerTimeline(filter) — OGS-65: Tất cả / Họp / Gọi / Email / Ghi chú / Hệ thống); "Xem thêm" nạp thêm 30. Ghi xong → nạp lại
// lịch sử + việc cần làm, refresh số đếm. Trạng thái: đang tải (khung xương), trống (theo bộ lọc), lỗi (Thử lại).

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

const EMPTY_TEXT = (t: Translate): Record<CustomerTimelineFilter, { text: string; add?: boolean }> => ({
  all: { text: t("chuaCoTuongTacNao"), add: true },
  MEETING: { text: t("chuaGhiBuoiHopNao"), add: true },
  CALL: { text: t("chuaGhiCuocGoiNao"), add: true },
  EMAIL: { text: t("chuaGhiEmailNaoVoi"), add: true },
  NOTE: { text: t("chuaCoGhiChuNao"), add: true },
  system: { text: t("chuaCoLichSuHe") },
});

export function CustomerTimelinePanel({ spaceId, customerId, today, meId, members, deals, canWrite, canComment, initialTimeline, initialFollowUps, initialMode }: CustomerTimelinePanelProps) {
  const t = useTranslations("components.sales.customer.customerTimelinePanel");
  const router = useRouter();
  const [filter, setFilter] = useState<CustomerTimelineFilter>("all");
  const [feed, setFeed] = useState(initialTimeline);
  const [loading, setLoading] = useState<"filter" | "more" | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [followUps, setFollowUps] = useState(initialFollowUps);
  const [completing, setCompleting] = useState<ReadonlySet<string>>(() => new Set());
  const reqRef = useRef(0);
  const mentionNames = members.map((m) => m.name);
  const tlInteractionFilter = useTranslations("common.interactionFilter");
  const filters = TIMELINE_FILTERS.map((f) => ({ ...f, label: tlInteractionFilter(f.key) }));
  const modes: ComposerMode[] = [...(canComment ? (["comment"] as const) : []), ...(canWrite ? (["activity", "todo"] as const) : [])];

  async function loadFeed(nextFilter: CustomerTimelineFilter, limit: number, mode: "filter" | "more") {
    const req = ++reqRef.current;
    setLoading(mode);
    try {
      const res = await getCustomerTimeline(spaceId, customerId, limit, nextFilter);
      if (req === reqRef.current) {
        setFeed(res);
        setLoadError(null);
      }
    } catch (err) {
      const message = actionErrorMessage(err, t("khongTaiDuocDongThoi"));
      if (req === reqRef.current) {
        if (mode === "filter") setFeed({ items: [], hasMore: false });
        setLoadError(message);
      }
      toast.error(message);
    } finally {
      if (req === reqRef.current) setLoading(null);
    }
  }

  async function reloadFollowUps() {
    try {
      setFollowUps(await getCustomerFollowUps({ customerId }));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongTaiDuocViecCan")));
    }
  }

  function pickFilter(f: CustomerTimelineFilter) {
    if (f === filter && loading !== "filter") return;
    setFilter(f);
    void loadFeed(f, STEP, "filter");
  }

  function onPosted(kind: ComposerMode, type?: string) {
    // Bình luận / việc cần làm chỉ hiện ở "Tất cả"; tương tác hiện ở "Tất cả" và đúng loại của nó.
    const shows = filter === "all" || (kind === "activity" && !!type && filter === type);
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
      toast.success(t("daXongViec"), { description: item.followUpNote ?? undefined });
      router.refresh();
      if (filter === "all" || filter === "NOTE") void loadFeed(filter, Math.max(STEP, feed.items.length), "filter");
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongDanhDauXongDuoc")));
    } finally {
      setCompleting((ids) => {
        const next = new Set(ids);
        next.delete(item.id);
        return next;
      });
    }
  }

  const empty = EMPTY_TEXT(t)[filter];
  return (
    <div className="space-y-3">
      <TimelineComposer modes={modes} spaceId={spaceId} customerId={customerId} meId={meId} today={today} members={members} deals={deals} initialMode={initialMode} onPosted={onPosted} />
      <TimelineTodos items={followUps} completing={completing} today={today} meId={meId} onToggle={toggleTodo} onAdd={canWrite ? () => requestCompose("todo") : undefined} />

      <div className="flex flex-wrap items-center gap-1.5 pt-1" role="group" aria-label={t("locDongThoiGianTheo")}>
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
        {loading === "filter" && <span className="ml-1 text-[12px] text-slate-600" role="status">{t("dangTai")}</span>}
        {canWrite && (
          <button type="button" onClick={() => setAdding(true)} className={`${BTN_SOLID} ml-auto`}>
            <Icon name="plus" size={14} strokeWidth={2.2} /> {t("themTuongTac")}
          </button>
        )}
      </div>

      <div aria-busy={loading === "filter"} className={`transition-opacity ${loading === "filter" ? "opacity-60" : ""}`}>
        {feed.items.length === 0 ? (
          loading === "filter" ? (
            <FeedSkeleton />
          ) : loadError ? (
            <div role="alert" className={`${CARD} flex flex-col items-center gap-2 px-6 py-10 text-center`}>
              <p className="text-[13px] font-medium text-red-700">{loadError}</p>
              <button type="button" onClick={() => void loadFeed(filter, STEP, "filter")} className={BTN_OUTLINE}>
                {t("thuLai")}
              </button>
            </div>
          ) : (
            <div className={`${CARD} flex flex-col items-center gap-2 px-6 py-10 text-center`}>
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                <Icon name="history" size={18} />
              </span>
              <p className="text-[13px] text-slate-600">{empty.text}</p>
              {empty.add && canWrite && (
                <button type="button" onClick={() => setAdding(true)} className={BTN_OUTLINE}>
                  {t("themTuongTac")}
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
            {loading === "more" ? t("dangTai") : t("xemThemHoatDongCu")}
          </button>
        </div>
      )}
      {adding && (
        <InteractionDialog
          spaceId={spaceId}
          customerId={customerId}
          meId={meId}
          members={members}
          deals={deals}
          onClose={() => setAdding(false)}
          onSaved={(item) => {
            setAdding(false);
            onPosted("activity", item.type);
          }}
        />
      )}
    </div>
  );
}
