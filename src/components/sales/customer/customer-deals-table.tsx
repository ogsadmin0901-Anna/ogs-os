"use client";

import { useState } from "react";
import Link from "next/link";
import type { CustomerDealRow, DealOutcome } from "@/actions/crm-customer-360";
import { formatVnDate, formatYmd } from "@/components/sales/customer/customer-format";
import { CreateDealButton } from "@/components/sales/customer/customer-quick-actions";
import { Icon } from "@/components/sales/customer/customer-icons";
import { Avatar, BTN_SOLID, CARD, FOCUS_RING } from "@/components/sales/customer/customer-ui";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { formatVnd } from "@/lib/sales/money";

// Tab "Deal" của khách: lọc Đang mở / Thắng / Thua, mỗi deal 1 dòng — giai đoạn (chip màu), kết quả, doanh thu
// dự kiến, PIC, ngày tạo / hạn. Bố cục theo bề rộng khung.

const OUTCOME: Record<DealOutcome, { label: string; badge: string }> = {
  OPEN: { label: "Đang mở", badge: "border-blue-200 bg-blue-50 text-blue-700" },
  WON: { label: "Thắng", badge: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  LOST: { label: "Thua", badge: "border-slate-200 bg-slate-100 text-slate-600" },
};

type Filter = "ALL" | DealOutcome;

interface CustomerDealsTableProps {
  spaceId: string;
  deals: CustomerDealRow[];
  createDeal?: {
    customerId: string;
    customerName: string;
    dealTypeId: string | null;
    stages: { id: string; name: string }[];
    members: { id: string; name: string; avatarUrl?: string | null }[];
    meId: string;
  };
}

export function CustomerDealsTable({ spaceId, deals, createDeal }: CustomerDealsTableProps) {
  const [filter, setFilter] = useState<Filter>("ALL");
  const counts: Record<Filter, number> = { ALL: deals.length, OPEN: 0, WON: 0, LOST: 0 };
  let expectedOpen = 0;
  for (const d of deals) {
    counts[d.outcome] += 1;
    if (d.outcome === "OPEN") expectedOpen += d.expectedValue ?? 0;
  }
  const rows = filter === "ALL" ? deals : deals.filter((d) => d.outcome === filter);
  const chips: { key: Filter; label: string }[] = [
    { key: "ALL", label: "Tất cả" },
    { key: "OPEN", label: "Đang mở" },
    { key: "WON", label: "Thắng" },
    { key: "LOST", label: "Thua" },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Lọc deal">
          {chips.map((c) => (
            <button
              key={c.key}
              type="button"
              aria-pressed={filter === c.key}
              onClick={() => setFilter(c.key)}
              className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold transition-colors ${FOCUS_RING} ${
                filter === c.key ? "border-slate-800 bg-slate-800 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900"
              }`}
            >
              {c.label}
              <span className={`tabular-nums ${filter === c.key ? "text-white/80" : "text-slate-500"}`}>{counts[c.key]}</span>
            </button>
          ))}
        </div>
        <span className="text-[12px] text-slate-600">
          Dự kiến (deal mở): <span className="font-semibold tabular-nums text-blue-700">{formatVnd(expectedOpen)}</span>
        </span>
        {createDeal && (
          <div className="ml-auto">
            <CreateDealButton spaceId={spaceId} {...createDeal} className={BTN_SOLID} />
          </div>
        )}
      </div>

      {rows.length === 0 ? (
        <div className={`${CARD} flex flex-col items-center gap-2 px-6 py-10 text-center`}>
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-indigo-50 text-indigo-600"><Icon name="deal" size={18} /></span>
          <p className="text-[13px] text-slate-600">{deals.length === 0 ? "Khách chưa có deal nào." : "Không có deal nào khớp bộ lọc."}</p>
          {deals.length === 0 && createDeal?.dealTypeId && <p className="text-[12px] text-slate-500">Bấm “Tạo deal” để bắt đầu theo dõi cơ hội bán hàng với khách.</p>}
        </div>
      ) : (
        <ul className={`${CARD} @container divide-y divide-slate-100`} aria-label="Deal của khách hàng">
          {rows.map((d) => (
            <DealRow key={d.id} spaceId={spaceId} deal={d} />
          ))}
        </ul>
      )}
    </div>
  );
}

function DealRow({ spaceId, deal: d }: { spaceId: string; deal: CustomerDealRow }) {
  return (
    <li className="grid gap-x-4 gap-y-2 px-4 py-3 transition-colors hover:bg-slate-50/70 @2xl:grid-cols-[minmax(0,1fr)_150px_190px] @2xl:items-center">
      <div className="min-w-0">
        <Link href={`/spaces/${spaceId}/work-items/${d.id}`} className={`block truncate text-[13px] font-semibold text-slate-800 hover:text-blue-700 hover:underline ${FOCUS_RING} rounded`} title={d.title}>
          {d.key && <span className="mr-1.5 text-[12px] font-semibold tabular-nums text-slate-500">{d.key}</span>}
          {d.title}
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px]">
          {d.stage ? (
            <span className="inline-flex h-5 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2 font-medium text-slate-700">
              <span className="h-2 w-2 rounded-full" style={{ background: d.stage.color }} aria-hidden />
              {d.stage.name}
            </span>
          ) : null}
          <span className={`inline-flex h-5 items-center rounded-full border px-2 text-[11px] font-semibold ${OUTCOME[d.outcome].badge}`}>{OUTCOME[d.outcome].label}</span>
          <span className="text-slate-500">
            Tạo {formatVnDate(d.createdAt)}
            {d.deadline && <> · hạn {formatYmd(d.deadline)}</>}
          </span>
        </div>
      </div>
      <div className="flex min-w-0 items-center gap-2 text-[12px] text-slate-700">
        {d.owner ? (
          <UserCardTrigger userId={d.owner.id} name={d.owner.name} className="inline-flex min-w-0 items-center gap-2">
            <Avatar name={d.owner.name} avatarUrl={d.owner.avatarUrl} size={22} />
            <span className="truncate hover:underline">{d.owner.name}</span>
          </UserCardTrigger>
        ) : (
          <span className="text-slate-500">Chưa gán PIC</span>
        )}
      </div>
      <div className="min-w-0 @2xl:text-right">
        <p className="text-[12px] text-slate-500">
          Dự kiến <span className="font-semibold tabular-nums text-slate-700">{d.expectedValue != null ? formatVnd(d.expectedValue) : "—"}</span>
        </p>
      </div>
    </li>
  );
}
