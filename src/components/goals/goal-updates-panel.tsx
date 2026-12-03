"use client";

import { useCallback, useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Info } from "lucide-react";
import type { GoalStatus } from "@prisma/client";
import { getGoalUpdates } from "@/actions/goal-updates";
import { GoalUpdateComposer } from "@/components/goals/goal-update-composer";
import { GoalUpdateFeed } from "@/components/goals/goal-update-feed";
import type { GoalUpdateItem } from "@/lib/goal-types";

// Tab "Cập nhật" của goal / popup KR — kiểu Atlassian Goals: ô đăng update (10 chấm, ngày mục tiêu, ≤280 ký tự)
// + lịch sử update. Trạng thái/điểm của goal/KR CHỈ đổi khi đăng update; không có gì tự tính.

export interface GoalUpdatesPanelProps {
  target: { goalId: string } | { keyResultId: string };
  /** Được đăng update (goal: sửa được goal; KR: sửa được KR — goal-rules.ts). */
  canPost: boolean;
  currentUserId: string;
  /** `goals.edit` (ADMIN luôn có): sửa / xoá update của người khác. */
  canEditOthers: boolean;
  /** Trạng thái/điểm/ngày hiện tại của goal hoặc KR (giá trị mặc định cho composer). */
  status: GoalStatus;
  score: number | null;
  targetDate: Date | null;
  startDate: Date | null;
  /** Chỉ KR: Current / Target hiện tại (ô Current trong composer). */
  currentValue?: number | null;
  targetValue?: number | null;
  /** Danh sách tải sẵn từ server (trang goal); không truyền → tự tải (popup KR). */
  initialUpdates?: GoalUpdateItem[];
  /** Gọi sau khi đăng / sửa / xoá update. */
  onChanged?: () => void;
}

interface UpdatesSource {
  /** null = đang tải lần đầu (hoặc tải lỗi). */
  items: GoalUpdateItem[] | null;
  failed: boolean;
  /** true = danh sách do server truyền (initialUpdates) → làm mới bằng router.refresh(). */
  controlled: boolean;
  refetch: () => Promise<void>;
  remove: (id: string) => void;
  patch: (id: string, body: string) => void;
}

/**
 * Nguồn dữ liệu: có initialUpdates → hiển thị nó (đổi theo router.refresh); không → tự gọi getGoalUpdates.
 * Sửa/xoá xong vá ngay bản cục bộ để UI phản hồi tức thì, bản mới từ server thay vào khi về.
 */
function useUpdatesSource(target: GoalUpdatesPanelProps["target"], initialUpdates?: GoalUpdateItem[]): UpdatesSource {
  const controlled = initialUpdates !== undefined;
  const goalId = "goalId" in target ? target.goalId : null;
  const keyResultId = "keyResultId" in target ? target.keyResultId : null;
  const [items, setItems] = useState<GoalUpdateItem[] | null>(initialUpdates ?? null);
  const [failed, setFailed] = useState(false);
  const [seenInitial, setSeenInitial] = useState(initialUpdates);
  if (initialUpdates !== seenInitial) {
    setSeenInitial(initialUpdates);
    if (initialUpdates) setItems(initialUpdates);
  }

  const load = useCallback(
    () => getGoalUpdates(goalId ? { goalId } : { keyResultId: keyResultId ?? "" }),
    [goalId, keyResultId],
  );

  const refetch = useCallback(async () => {
    try {
      setItems(await load());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [load]);

  useEffect(() => {
    if (controlled) return;
    let alive = true;
    load()
      .then((list) => {
        if (!alive) return;
        setItems(list);
        setFailed(false);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [controlled, load]);

  const remove = useCallback((id: string) => setItems((prev) => prev && prev.filter((u) => u.id !== id)), []);
  const patch = useCallback(
    (id: string, body: string) =>
      setItems((prev) => prev && prev.map((u) => (u.id === id ? { ...u, body, editedAt: new Date() } : u))),
    [],
  );

  return { items, failed, controlled, refetch, remove, patch };
}

export function GoalUpdatesPanel({
  target,
  canPost,
  currentUserId,
  canEditOthers,
  status,
  score,
  targetDate,
  startDate,
  currentValue,
  targetValue,
  initialUpdates,
  onChanged,
}: GoalUpdatesPanelProps) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const source = useUpdatesSource(target, initialUpdates);
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const noun = "goalId" in target ? "goal" : "KR";
  const count = source.items?.length ?? 0;

  // Sau mỗi lần đăng/sửa/xoá: làm mới trang (header, danh sách goal…), tự tải lại nếu không có initialUpdates.
  async function afterMutation() {
    startRefresh(() => router.refresh());
    if (!source.controlled) await source.refetch();
    onChanged?.();
  }

  return (
    <div className="space-y-5 p-4">
      {canPost ? (
        <GoalUpdateComposer
          target={target}
          status={status}
          score={score}
          targetDate={targetDate}
          startDate={startDate}
          currentValue={currentValue}
          targetValue={targetValue}
          lastBody={source.items?.[0]?.body ?? null}
          refreshing={refreshing}
          onPosted={afterMutation}
        />
      ) : (
        <p className="flex items-center gap-1.5 text-[12px] text-slate-500">
          <Info size={13} className="shrink-0 text-slate-400" aria-hidden />
          Bạn không có quyền đăng cập nhật cho {noun} này.
        </p>
      )}

      <section aria-labelledby={headingId}>
        <h3 ref={headingRef} id={headingId} tabIndex={-1} className="mb-1 text-[13px] font-semibold text-slate-800 outline-none">
          Lịch sử cập nhật
          {count > 0 ? <span className="ml-1 font-normal text-slate-500">({count})</span> : null}
        </h3>
        <FeedState source={source} canPost={canPost} noun={noun}>
          {(items) => (
            <GoalUpdateFeed
              updates={items}
              currentUserId={currentUserId}
              canEditOthers={canEditOthers}
              canPost={canPost}
              noun={noun}
              onEdited={(id, body) => {
                source.patch(id, body);
                void afterMutation();
              }}
              onDeleted={(id) => {
                source.remove(id);
                headingRef.current?.focus(); // dòng vừa xoá biến mất → đưa focus về đầu lịch sử
                void afterMutation();
              }}
            />
          )}
        </FeedState>
      </section>
    </div>
  );
}

/** Đang tải / lỗi / trống / có dữ liệu. */
function FeedState({
  source,
  canPost,
  noun,
  children,
}: {
  source: UpdatesSource;
  canPost: boolean;
  noun: string;
  children: (items: GoalUpdateItem[]) => ReactNode;
}) {
  const { items, failed, refetch } = source;
  const retry = (
    <button
      type="button"
      onClick={() => void refetch()}
      className="font-medium text-blue-600 hover:underline focus-visible:underline focus-visible:outline-none"
    >
      Thử lại
    </button>
  );

  if (items == null && !failed) {
    return (
      <div role="status" className="space-y-3 pt-2">
        <span className="sr-only">Đang tải cập nhật…</span>
        <div className="h-14 animate-pulse rounded-lg bg-slate-100" />
        <div className="h-14 animate-pulse rounded-lg bg-slate-100" />
      </div>
    );
  }
  if (items == null) {
    return (
      <p role="alert" className="pt-2 text-[13px] text-slate-700">
        Không tải được lịch sử cập nhật. {retry}
      </p>
    );
  }
  if (items.length === 0) {
    return (
      <p className="mt-2 rounded-lg border border-dashed border-slate-200 px-4 py-6 text-center text-[13px] text-slate-500">
        {canPost
          ? `Chưa có cập nhật nào. Đăng cập nhật đầu tiên để ${noun} có trạng thái.`
          : "Người phụ trách chưa đăng cập nhật nào."}
      </p>
    );
  }
  return (
    <>
      {failed ? (
        <p role="alert" className="mb-2 text-[12px] text-red-600">
          Không tải lại được danh sách mới nhất. {retry}
        </p>
      ) : null}
      {children(items)}
    </>
  );
}
