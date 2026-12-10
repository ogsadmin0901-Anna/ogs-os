import { useTranslations } from "next-intl";
interface WorkItemType { id: string; name: string; icon: string; color: string }

export function WorkItemTypeIcon({ type, size = 16 }: { type: WorkItemType | null; size?: number }) {
  const t = useTranslations("components.spaces.workItemTypeIcon");
  const color = type?.color ?? "#94a3b8";
  const s = size;
  const name = (type?.name ?? "").toLowerCase();

  // Epic: violet square with lightning bolt
  if (name.includes("epic")) return (
    <span title={type?.name ?? t("epic")}>
      <svg width={s} height={s} viewBox="0 0 16 16" className="shrink-0">
        <rect x="1" y="1" width="14" height="14" rx="2" fill={color} />
        <path d="M9 3L5 9h3l-1 4 4-6H8l1-4z" fill="white" />
      </svg>
    </span>
  );

  // Story/US: green background with white plus (like Jira)
  if (name.includes("story") || name.includes("us")) return (
    <span title={type?.name ?? t("story")}>
      <svg width={s} height={s} viewBox="0 0 16 16" className="shrink-0">
        <rect x="1" y="1" width="14" height="14" rx="2" fill={color} />
        <path d="M8 4.5v7M4.5 8h7" stroke="white" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </span>
  );

  // Bug: Jira-style bug icon in color
  if (name.includes("bug")) return (
    <span title={type?.name ?? t("bug")}>
      <svg width={s} height={s} viewBox="0 0 12 12" className="shrink-0" fill="none" stroke={color} strokeWidth="1.3" strokeLinecap="round">
        <circle cx="6" cy="3.8" r="1.3" />
        <rect x="3.8" y="5" width="4.4" height="5" rx="2.2" />
        <line x1="6" y1="5.5" x2="6" y2="9.5" strokeWidth="0.7" />
        <line x1="5" y1="3.2" x2="3.8" y2="2" />
        <line x1="7" y1="3.2" x2="8.2" y2="2" />
        <line x1="3.8" y1="6.8" x2="2" y2="6.3" />
        <line x1="8.2" y1="6.8" x2="10" y2="6.3" />
        <line x1="3.8" y1="8.8" x2="2" y2="9.3" />
        <line x1="8.2" y1="8.8" x2="10" y2="9.3" />
      </svg>
    </span>
  );

  // Default: Task (filled square with horizontal lines)
  return (
    <span title={type?.name ?? t("task")}>
      <svg width={s} height={s} viewBox="0 0 16 16" className="shrink-0">
        <rect x="1" y="1" width="14" height="14" rx="2" fill={color} />
        <line x1="4.5" y1="5.5" x2="11.5" y2="5.5" stroke="white" strokeWidth="1.5" strokeLinecap="round" />
        <line x1="4.5" y1="8" x2="11.5" y2="8" stroke="white" strokeWidth="1.5" strokeLinecap="round" />
        <line x1="4.5" y1="10.5" x2="9" y2="10.5" stroke="white" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    </span>
  );
}
