"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { OS_ACTION_CLASS, OsTable, SectionCard, StatusChip, type OsColumn } from "@/components/os/os-ui";
import { useCommerceT } from "@/components/commerce/commerce-locale";
import { StatRow } from "@/components/commerce/booking-ui";
import { VIDEO_STATUS_TONE, VideoDrawer, videoStatusKey } from "@/components/commerce/video-drawer";
import type { VideoRow } from "@/lib/commerce/booking-types";
import { VIDEO_STATUSES, type VideoSummary } from "@/lib/commerce/video-booking-model";
import { formatYmd } from "@/lib/finance/finance-format";

// Tab Video Booking (OGS-82 mục 7): hàng thẻ số (số video mỗi trạng thái + ngày bàn giao kế tiếp) và danh sách video — tiêu đề,
// trạng thái, số vòng / quota, cờ "Vượt quota sửa", ngày bàn giao, người duyệt. Bấm tiêu đề → ngăn kéo chi tiết + bảng phiên bản.
// Mobile: OsTable tự thành thẻ. Số đếm theo bộ lọc đang chọn.

export function VideoTab({
  rows,
  summary,
  canManage,
  viewerId,
  filtered,
  clearFiltersHref,
}: {
  rows: VideoRow[];
  summary: VideoSummary;
  canManage: boolean;
  viewerId: string;
  filtered: boolean;
  clearFiltersHref: string;
}) {
  const { t, locale } = useCommerceT();
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = openId ? (rows.find((r) => r.id === openId) ?? null) : null;

  const addButton = canManage ? (
    <button type="button" data-commerce-create onClick={() => setCreating(true)} className={OS_ACTION_CLASS}>
      <Plus size={12} aria-hidden /> {t("video.add")}
    </button>
  ) : null;

  const statRow = (
    <StatRow
      items={[
        ...VIDEO_STATUSES.map((s) => ({ key: s, label: t(videoStatusKey(s)), value: summary.byStatus[s] })),
        { key: "next", label: t("video.kpi.next"), value: summary.nextDueDate ? formatYmd(summary.nextDueDate, locale) : "—", hint: t("video.kpi.nextHint") },
      ]}
    />
  );

  const dialogs = (
    <>
      {creating && <VideoDrawer video={null} canManage={canManage} viewerId={viewerId} onClose={() => setCreating(false)} onCreated={(id) => setOpenId(id)} />}
      {open && <VideoDrawer key={open.id} video={open} canManage={canManage} viewerId={viewerId} onClose={() => setOpenId(null)} />}
    </>
  );

  if (rows.length === 0) {
    return (
      <>
        {statRow}
        {filtered ? (
          <ScreenNoResults title={t("video.noResults")} onClear={() => router.push(clearFiltersHref)} />
        ) : (
          <ScreenEmpty title={t("video.emptyTitle")} hint={canManage ? t("video.emptyHint") : t("video.emptyHintView")} action={addButton ?? undefined} />
        )}
        {dialogs}
      </>
    );
  }

  const columns: OsColumn<VideoRow>[] = [
    {
      key: "title",
      header: t("video.col.title"),
      mobile: "title",
      cell: (r) => (
        <button type="button" data-commerce-video-open={r.id} onClick={() => setOpenId(r.id)} className="text-left font-semibold text-[#1A2B20] hover:underline">
          {r.title}
        </button>
      ),
    },
    { key: "status", header: t("video.col.status"), mobile: "status", cell: (r) => <StatusChip label={t(videoStatusKey(r.status))} tone={VIDEO_STATUS_TONE[r.status]} /> },
    {
      key: "rounds",
      header: t("video.col.rounds"),
      className: "tabular-nums",
      cell: (r) => <span data-commerce-video-rounds={r.id}>{t("video.rounds", { rounds: r.rounds, quota: r.revisionQuota })}</span>,
    },
    {
      key: "flags",
      header: t("video.col.flags"),
      cell: (r) =>
        r.overQuota || r.archived ? (
          <span className="flex flex-wrap gap-1">
            {r.overQuota && <StatusChip label={t("video.flag.overQuota")} tone="red" />}
            {r.archived && <StatusChip label={t("flag.archived")} tone="gray" />}
          </span>
        ) : (
          <span className="text-slate-300">—</span>
        ),
    },
    { key: "due", header: t("video.col.due"), className: "tabular-nums", cell: (r) => formatYmd(r.dueDate, locale) },
    { key: "reviewer", header: t("video.col.reviewer"), cell: (r) => r.reviewer?.name ?? "—" },
    { key: "customer", header: t("col.customer"), cell: (r) => r.customer?.name ?? "—" },
    { key: "pic", header: t("col.pic"), cell: (r) => r.pic?.name ?? "—" },
  ];

  return (
    <>
      {statRow}
      <SectionCard title={t("video.sectionTitle")} subtitle={t("video.count", { count: rows.length })} action={addButton}>
        <OsTable columns={columns} rows={rows} rowKey={(r) => r.id} />
      </SectionCard>
      {dialogs}
    </>
  );
}
