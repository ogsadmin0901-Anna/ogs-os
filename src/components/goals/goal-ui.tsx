import { Goal as GoalGlyph, TrendingUp as KrGlyph } from "lucide-react";
import type { GoalStatus } from "@prisma/client";
import { GOAL_SCORE_MAX, GOAL_STATUS_META, formatGoalScore } from "@/lib/goal-status";
import { UserAvatar } from "@/components/ui/user-avatar";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Primitive UI dùng chung cho Goal/KR (list, chi tiết, Home, timeline). Không state → dùng được ở cả server.

/** Lozenge trạng thái kiểu Jira: "0.7 ĐÚNG TIẾN ĐỘ" / "CHƯA CẬP NHẬT" — nhãn theo ngôn ngữ (common.goalStatus, OGS-100). */
export function GoalStatusLozenge({
  status,
  score,
  className,
  title,
}: {
  status: GoalStatus;
  score?: number | null;
  className?: string;
  /** Chữ khi rê chuột; mặc định = gợi ý tiếng Việt của trạng thái. */
  title?: string;
}) {
  const tStatus = useTranslations("common.goalStatus");
  const meta = GOAL_STATUS_META[status];
  const scoreText = formatGoalScore(score);
  return (
    <span
      title={title ?? tStatus(`${status}.hint`)}
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-[3px] px-1.5 py-px text-[11px] font-bold uppercase leading-4 tracking-[0.03em]",
        meta.lozenge,
        className,
      )}
    >
      {scoreText && <span className="tabular-nums">{scoreText}</span>}
      {tStatus(`${status}.label`)}
    </span>
  );
}

/** 10 chấm điểm (chỉ hiển thị). Phần update (phần 2) dùng bản bấm được. */
export function GoalScoreDots({
  status,
  score,
  className,
}: {
  status: GoalStatus;
  score: number | null;
  className?: string;
}) {
  const t = useTranslations("components.goals.goalUi");
  const filled = score ?? 0;
  const fill = GOAL_STATUS_META[status].dot;
  return (
    <span
      className={cn("inline-flex items-center gap-[3px]", className)}
      aria-label={score == null ? t("chuaChamDiem") : t("diem", { value: formatGoalScore(score) ?? "" })}
      role="img"
    >
      {Array.from({ length: GOAL_SCORE_MAX }, (_, i) => (
        <span key={i} className={cn("h-2 w-2 rounded-full", i < filled ? fill : "bg-slate-200")} />
      ))}
    </span>
  );
}

/** Icon goal (lucide "Goal" — bia + cờ kiểu Jira). Goal cha tô cam, goal lá xám. */
export function GoalIcon({ isParent = false, size = 15 }: { isParent?: boolean; size?: number }) {
  const t = useTranslations("components.goals.goalUi");
  return (
    <span
      className={cn("flex shrink-0 items-center justify-center", isParent ? "text-orange-500" : "text-slate-500")}
      title={isParent ? t("goalCoGoalCon") : t("goal")}
    >
      <GoalGlyph size={size} strokeWidth={isParent ? 2.2 : 1.9} />
    </span>
  );
}

/** Icon Key Result (đường đi lên), tô màu theo trạng thái KR. */
export function KeyResultIcon({ status, size = 14 }: { status: GoalStatus; size?: number }) {
  const t = useTranslations("components.goals.goalUi");
  return (
    <span className={cn("flex shrink-0 items-center justify-center", GOAL_STATUS_META[status].text)} title={t("keyResult")}>
      <KrGlyph size={size} strokeWidth={2.2} />
    </span>
  );
}

// Shade -600/-700: chữ trắng 12px đậm đạt tương phản WCAG AA (≥4.5:1).
const AVATAR_COLORS = [
  "bg-blue-600", "bg-violet-600", "bg-emerald-700", "bg-amber-700",
  "bg-rose-600", "bg-cyan-700", "bg-indigo-600", "bg-teal-700",
];

export function avatarColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

/** Avatar người (ảnh đại diện nếu có, ngược lại chữ cái đầu). person=null → vòng tròn rỗng "Chưa gán". */
export function PersonAvatar({
  person,
  size = 24,
  className,
}: {
  person: { name: string; avatarUrl?: string | null } | null;
  size?: number;
  className?: string;
}) {
  const t = useTranslations("components.goals.goalUi");
  const style = { width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.42)) };
  if (!person) {
    return (
      <span
        title={t("chuaGanNguoiPhuTrach")}
        style={style}
        className={cn("inline-flex shrink-0 items-center justify-center rounded-full border border-dashed border-slate-300 text-slate-400", className)}
      >
        ?
      </span>
    );
  }
  return (
    <UserAvatar
      name={person.name}
      avatarUrl={person.avatarUrl}
      title={person.name}
      style={style}
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white", avatarColor(person.name), className)}
    />
  );
}
