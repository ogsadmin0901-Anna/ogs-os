import type { ReactNode } from "react";
import type { Customer360 } from "@/actions/crm-customer-360";
import { formatVnDateTime } from "@/components/sales/customer/customer-format";
import { formatVnd } from "@/lib/sales/money";

// Khối "Tổng quan" cột trái: ô chỉ số 2 cột — doanh thu dự kiến của deal đang mở, số deal (thanh mở / thắng / thua),
// tương tác gần nhất.

type Tone = "default" | "blue";

const VALUE_TONE: Record<Tone, string> = {
  default: "text-slate-900",
  blue: "text-blue-700",
};

function Tile({ label, value, hint, tone = "default", testId, wide, children }: { label: string; value: ReactNode; hint?: ReactNode; tone?: Tone; testId?: string; wide?: boolean; children?: ReactNode }) {
  return (
    <div className={`min-w-0 rounded-lg border border-slate-200/80 bg-slate-50/60 px-3 py-2.5 ${wide ? "col-span-2" : ""}`}>
      <dt className="truncate text-[12px] font-medium text-slate-500">{label}</dt>
      <dd className={`mt-0.5 truncate text-[15px] font-bold leading-6 tracking-tight tabular-nums ${VALUE_TONE[tone]}`} data-testid={testId}>
        {value}
      </dd>
      {hint && <dd className="truncate text-[12px] text-slate-500">{hint}</dd>}
      {children && <dd>{children}</dd>}
    </div>
  );
}

export function CustomerMetricTiles({ data }: { data: Customer360 }) {
  const m = data.metrics;
  const totalDeals = m.deals.OPEN + m.deals.WON + m.deals.LOST;

  const dealBar =
    totalDeals > 0 ? (
      <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-slate-200/80" role="img" aria-label={`${m.deals.OPEN} deal mở, ${m.deals.WON} thắng, ${m.deals.LOST} thua`}>
        <span className="bg-blue-500" style={{ width: `${(m.deals.OPEN / totalDeals) * 100}%` }} />
        <span className="bg-emerald-500" style={{ width: `${(m.deals.WON / totalDeals) * 100}%` }} />
        <span className="bg-slate-400" style={{ width: `${(m.deals.LOST / totalDeals) * 100}%` }} />
      </div>
    ) : null;

  return (
    <dl className="grid grid-cols-2 gap-2">
      <Tile label="Doanh thu dự kiến" value={formatVnd(m.expectedOpen)} tone="blue" hint={`${m.deals.OPEN} deal đang mở`} />
      <Tile
        label="Deal"
        value={
          <>
            {m.deals.OPEN} <span className="text-[12px] font-semibold text-slate-500">mở</span>
          </>
        }
        hint={`${m.deals.WON} thắng · ${m.deals.LOST} thua`}
      >
        {dealBar}
      </Tile>
      <Tile wide label="Tương tác gần nhất" value={m.lastInteractionAt ? formatVnDateTime(m.lastInteractionAt) : "—"} />
    </dl>
  );
}
