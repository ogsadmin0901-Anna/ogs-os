import {
  AtSign,
  IterationCw,
  ChartNoAxesColumnIncreasing,
  CircleChevronDown,
  CircleDot,
  Clock3,
  FolderKanban,
  MessagesSquare,
  Sigma,
  Target,
  TrendingUp,
  Zap,
} from "lucide-react";
import type { ColumnKey } from "./feedback-view";
import { useTranslations } from "next-intl";

/** Icon trước tên cột — theo kiểu field của Jira Product Discovery. */
export function ColumnIcon({ column, size = 14 }: { column: ColumnKey; size?: number }) {
  const t = useTranslations("components.feedback.columnIcon");
  const p = { size, strokeWidth: 2, "aria-hidden": true as const, className: "shrink-0 text-slate-500" };
  switch (column) {
    case "title":
      return <span aria-hidden className="shrink-0 text-[12px] font-semibold tracking-tight text-slate-500">{t("aa")}</span>;
    case "kind":
    case "product":
    case "theme":
      return <CircleChevronDown {...p} />;
    case "project":
      return <FolderKanban {...p} />;
    case "target":
      return <Target {...p} />;
    case "epic":
      return <Zap {...p} />;
    case "insights":
      return <TrendingUp {...p} />;
    case "comments":
      return <MessagesSquare {...p} />;
    case "reach":
    case "impact":
    case "effort":
      return <ChartNoAxesColumnIncreasing {...p} />;
    case "score":
      return <Sigma {...p} />;
    case "status":
      return <CircleDot {...p} />;
    case "sprint":
      return <IterationCw {...p} />;
    case "assignee":
    case "reporter":
      return <AtSign {...p} />;
    case "created":
      return <Clock3 {...p} />;
  }
}
