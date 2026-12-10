"use client";

import { overlapsScale } from "@/lib/timeline-goal-focus";
import { diffDays, type TimelineScale } from "@/lib/timeline-scale";
import { useTranslations } from "next-intl";

// Lane SPRINTS + RELEASES đầu lưới Timeline space (tách khỏi space-timeline.tsx) + công thức vị trí thanh dùng chung.

type DateLike = Date | string | null;

const MS_DAY = 86_400_000;
/** Thanh chỉ có ngày bắt đầu → dài mặc định 30 ngày. */
const DEFAULT_BAR_DAYS = 30;
/**
 * Bề rộng tối thiểu của thanh (px) để luôn thấy / bấm được. Tính theo px chứ không theo % của thang: % của thang dài
 * (nhiều tháng) kéo thanh ngắn dài ra — xem theo tuần, thanh 1 tuần từng tràn sang tuần sau.
 */
export const MIN_BAR_PX = 24;

function toDate(d: DateLike): Date | null {
  if (!d) return null;
  return typeof d === "string" ? new Date(d) : d;
}

/**
 * Vị trí thanh (% trong vùng thời gian), kẹp trong thang; rộng tối thiểu MIN_BAR_PX để luôn bấm / thấy được.
 * Ngày kết thúc TÍNH CẢ ngày đó (như thanh goal): thanh chạy tới hết ngày cuối — tuần Thứ Hai → Chủ Nhật phủ đủ 7 cột.
 * Thanh ngược (bắt đầu sau kết thúc: việc tạo sau hạn, sprint bắt đầu sau hạn) vẽ từ ngày sớm → ngày muộn.
 */
export function barPosition(start: Date | null, end: Date | null, scale: TimelineScale): {
  left: string;
  width: string;
  /** Vị trí đầu thanh theo % của thang (đã kẹp ≥ 0) — để đặt tay kéo trong phần lưới đang thấy. */
  leftPct: number;
  /** Bề rộng theo % của thang (chưa tính MIN_BAR_PX) — để biết thanh hẹp. */
  widthPct: number;
  /** Đầu thanh trước khung đang xem → bị cắt ở mép trái lưới (tay kéo trái đặt ở mép lưới). */
  clippedLeft: boolean;
  /** Cuối thanh sau khung đang xem → bị cắt ở mép phải lưới. */
  clippedRight: boolean;
} {
  const { timelineStart, timelineEnd, totalDays } = scale;
  const s = start ?? timelineStart;
  const [from, last] = end && end < s ? [end, s] : [s, end];
  const to = last ? new Date(last.getTime() + MS_DAY) : new Date(from.getTime() + DEFAULT_BAR_DAYS * MS_DAY);
  const cs = from < timelineStart ? timelineStart : from;
  const ce = to > timelineEnd ? timelineEnd : to;
  const leftPct = totalDays > 0 ? (diffDays(timelineStart, cs) / totalDays) * 100 : 0;
  const widthPct = Math.max(0, totalDays > 0 ? (diffDays(cs, ce) / totalDays) * 100 : 2);
  return {
    left: `${Math.max(0, leftPct)}%`,
    width: `max(${widthPct}%, ${MIN_BAR_PX}px)`,
    leftPct: Math.max(0, leftPct),
    widthPct,
    clippedLeft: diffDays(timelineStart, from) < 0,
    clippedRight: diffDays(to, timelineEnd) < 0,
  };
}

interface LaneSprint { id: string; name: string; startDate: DateLike; endDate: DateLike }
interface LaneRelease { id: string; name: string; status: string; releaseDate: DateLike }

interface TimelineLanesProps {
  sprints: readonly LaneSprint[];
  releases: readonly LaneRelease[];
  scale: TimelineScale;
  leftW: number;
  /** Xem theo goal: chỉ sprint / release nằm trong khoảng của goal, lane gọn hơn. */
  planView: boolean;
}

export function TimelineLanes({ sprints, releases, scale, leftW, planView }: TimelineLanesProps) {
  const t = useTranslations("components.spaces.timelineLanes");
  // Chỉ sprint / release nằm (một phần) trong thang — thang theo goal, hoặc cửa sổ cột ngày quanh tháng đang xem khi dữ
  // liệu trải nhiều năm. Xem thường: sprint chưa có ngày vẫn hiện như cũ (mép trái).
  const laneSprints = sprints.filter((sp) => (!planView && !sp.startDate && !sp.endDate) || overlapsScale(sp.startDate, sp.endDate, scale));
  const laneReleases = releases.filter((r) => r.releaseDate && overlapsScale(r.releaseDate, r.releaseDate, scale));
  const grid = { gridTemplateColumns: `${leftW}px 1fr` };
  return (
    <>
      {laneSprints.length > 0 && (
        <div className="grid border-b border-slate-100" style={grid}>
          <div className="sticky left-0 z-30 border-r border-slate-100 bg-white px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{t("sprints")}</div>
          <div className="relative py-1.5">
            {laneSprints.map((sp) => {
              const pos = barPosition(toDate(sp.startDate), toDate(sp.endDate), scale);
              return (
                <div key={sp.id} title={sp.name} className="absolute top-1/2 -translate-y-1/2 h-5 rounded-md bg-blue-100 border border-blue-200 flex items-center px-1.5 overflow-hidden" style={{ left: pos.left, width: pos.width }}>
                  <span className="text-[9px] font-semibold text-blue-700 truncate">{sp.name}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {laneReleases.length > 0 && (
        <div className="grid border-b border-slate-100" style={grid}>
          <div className={`sticky left-0 z-30 border-r border-slate-100 bg-white px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500 ${planView ? "py-1" : "py-1.5"}`}>{t("releases")}</div>
          <div className={`relative ${planView ? "py-1" : "py-1.5"}`}>
            {laneReleases.map((r) => {
              const d = toDate(r.releaseDate);
              if (!d) return null;
              const leftPct = scale.totalDays > 0 ? (diffDays(scale.timelineStart, d) / scale.totalDays) * 100 : 0;
              return (
                <div key={r.id} className="absolute top-1/2 -translate-y-1/2" style={{ left: `${leftPct}%` }}>
                  <div className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-semibold ${r.status === "RELEASED" ? "bg-green-100 text-green-700" : "bg-violet-100 text-violet-700"}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${r.status === "RELEASED" ? "bg-green-500" : "bg-violet-500"}`} />{r.name}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
