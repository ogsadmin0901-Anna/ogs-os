"use client";

import Link from "next/link";

interface ActivityItem {
  id: string;
  type: string;
  title: string;
  description: string;
  link: string | null;
  userName: string;
  createdAt: Date;
}

const TYPE_CONFIG: Record<string, { icon: string; color: string }> = {
  bug_created: { icon: "B", color: "bg-blue-100 text-blue-700" },
  comment: { icon: "C", color: "bg-violet-100 text-violet-700" },
  status_change: { icon: "S", color: "bg-amber-100 text-amber-700" },
  test_round: { icon: "T", color: "bg-green-100 text-green-700" },
};

export function ActivityTimeline({ activities }: { activities: ActivityItem[] }) {
  if (activities.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200/60 bg-white py-16 text-center shadow-sm">
        <p className="text-[14px] text-slate-400">No activity yet</p>
      </div>
    );
  }

  // Group by date
  const grouped: { date: string; items: ActivityItem[] }[] = [];
  for (const item of activities) {
    const d = new Date(item.createdAt);
    const dateStr = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
    const existing = grouped.find((g) => g.date === dateStr);
    if (existing) {
      existing.items.push(item);
    } else {
      grouped.push({ date: dateStr, items: [item] });
    }
  }

  return (
    <div className="space-y-6">
      {grouped.map((group) => (
        <div key={group.date}>
          <div className="mb-3 flex items-center gap-3">
            <span className="text-[12px] font-semibold text-slate-500">{group.date}</span>
            <div className="h-px flex-1 bg-slate-200" />
          </div>
          <div className="space-y-1">
            {group.items.map((item) => {
              const config = TYPE_CONFIG[item.type] ?? { icon: "?", color: "bg-slate-100 text-slate-600" };
              const content = (
                <div className="flex items-start gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-slate-50">
                  <div className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${config.color}`}>
                    {config.icon}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] text-slate-800">
                      <span className="font-semibold">{item.userName}</span>
                      {" "}
                      <span className="text-slate-500">{item.title}</span>
                    </p>
                    <p className="mt-0.5 truncate text-[12px] text-slate-500">{item.description}</p>
                  </div>
                  <span className="shrink-0 text-[10px] text-slate-400 mt-1">
                    {new Date(item.createdAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}
                  </span>
                </div>
              );

              return item.link ? (
                <Link key={item.id} href={item.link} className="block">
                  {content}
                </Link>
              ) : (
                <div key={item.id}>{content}</div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
