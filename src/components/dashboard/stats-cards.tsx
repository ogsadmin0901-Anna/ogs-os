import { Card, CardContent } from "@/components/ui/card";

interface StatsCardsProps {
  stats: {
    openBugs: number;
    criticalBugs: number;
    productionBugs: number;
    totalResolved: number;
    avgResolutionDays: number;
  };
}

const cards = [
  {
    key: "openBugs" as const,
    title: "Open Bugs",
    dotColor: "bg-amber-500",
    textColor: "text-amber-600",
    suffix: null,
  },
  {
    key: "criticalBugs" as const,
    title: "Critical Bugs",
    dotColor: "bg-red-500",
    textColor: "text-red-600",
    suffix: null,
  },
  {
    key: "productionBugs" as const,
    title: "Production Bugs",
    dotColor: "bg-orange-500",
    textColor: "text-orange-600",
    suffix: null,
  },
  {
    key: "totalResolved" as const,
    title: "Total Resolved",
    dotColor: "bg-green-500",
    textColor: "text-green-600",
    suffix: null,
  },
  {
    key: "avgResolutionDays" as const,
    title: "Avg Resolution Time",
    dotColor: "bg-blue-500",
    textColor: "text-blue-600",
    suffix: "days",
  },
];

export function StatsCards({ stats }: StatsCardsProps) {
  return (
    <div className="grid gap-5 md:grid-cols-3">
      {cards.map((card, index) => (
        <Card
          key={card.key}
          className={`card-hover animate-fade-in animate-fade-in-delay-${index + 1} overflow-hidden border-0 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04),0_1px_2px_-1px_rgba(0,0,0,0.04)]`}
        >
          <CardContent className="p-5">
            <div className="flex items-center gap-2 mb-3">
              <div className={`h-2 w-2 rounded-full ${card.dotColor}`} />
              <span className="text-[13px] font-medium text-slate-500">
                {card.title}
              </span>
            </div>
            <div className={`text-3xl font-bold tracking-tight ${card.textColor}`}>
              {stats[card.key]}
              {card.suffix && (
                <span className="ml-1 text-lg font-medium text-slate-400">{card.suffix}</span>
              )}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
