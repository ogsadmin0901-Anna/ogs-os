"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CustomSelect } from "@/components/custom-select";
import { flattenTree } from "@/lib/hr/hr-model";
import {
  CEO_PERIOD_ERROR,
  CEO_DATE_ERROR,
  ceoListHref,
  ceoOverviewHref,
  monthPeriod,
  type CeoListKind,
} from "@/lib/ceo/ceo-overview-model";
import { isYmd } from "@/lib/calendar-time";
import type { CeoFilterOptions } from "@/lib/ceo/ceo-queries";

// Thanh lọc Tổng quan CEO (OGS-36): kỳ (từ – đến), Team, Khách. Mọi giá trị nằm trên URL (giữ khi Quay lại / mở lại link).
// Kỳ sai (từ > đến) → báo ngay dưới ô ngày, KHÔNG đổi URL (không truy vấn). Đổi bộ lọc → về trang 1.

const ALL = "all";

interface Props {
  from: string;
  to: string;
  team: string;
  customer: string;
  /** Đang ở danh sách chung → giữ thẻ khi đổi bộ lọc. */
  card?: CeoListKind | null;
  /** Lỗi kỳ từ URL (mở link sai). */
  error: string | null;
  today: string;
  options: CeoFilterOptions;
}

export function CeoFilterBar({ from, to, team, customer, card, error, today, options }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [draftFrom, setDraftFrom] = useState(from);
  const [draftTo, setDraftTo] = useState(to);
  const [dateError, setDateError] = useState<string | null>(error);

  const teamOptions = useMemo(
    () => [
      { value: ALL, label: "Mọi team" },
      ...flattenTree(options.teams).map((t) => ({
        value: t.id,
        label: t.isActive ? t.name : `${t.name} (ngừng sử dụng)`,
        depth: t.depth || undefined,
      })),
    ],
    [options.teams],
  );
  const customerOptions = useMemo(
    () => [{ value: ALL, label: "Mọi khách" }, ...options.customers.map((c) => ({ value: c.id, label: c.code ? `${c.code} · ${c.name}` : c.name }))],
    [options.customers],
  );

  function go(next: { from: string; to: string; team: string; customer: string }) {
    if (!isYmd(next.from) || !isYmd(next.to)) return setDateError(CEO_DATE_ERROR);
    if (next.from > next.to) return setDateError(CEO_PERIOD_ERROR);
    setDateError(null);
    const href = card ? ceoListHref(next, card, 1) : ceoOverviewHref(next);
    startTransition(() => router.push(href));
  }

  const current = { from: draftFrom, to: draftTo, team, customer };
  const month = monthPeriod(today);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]" aria-busy={pending}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-[12px] font-medium text-slate-600">
          Từ ngày
          <input
            type="date"
            value={draftFrom}
            onChange={(e) => {
              setDraftFrom(e.target.value);
              go({ ...current, from: e.target.value });
            }}
            aria-invalid={!!dateError}
            className="h-8 rounded-md border border-slate-200 px-2 text-[13px] text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        </label>
        <label className="flex flex-col gap-1 text-[12px] font-medium text-slate-600">
          Đến ngày
          <input
            type="date"
            value={draftTo}
            onChange={(e) => {
              setDraftTo(e.target.value);
              go({ ...current, to: e.target.value });
            }}
            aria-invalid={!!dateError}
            className="h-8 rounded-md border border-slate-200 px-2 text-[13px] text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        </label>
        <button
          type="button"
          onClick={() => {
            setDraftFrom(month.from);
            setDraftTo(month.to);
            go({ ...current, ...month });
          }}
          className="h-8 rounded-md px-2.5 text-[12px] font-medium text-blue-600 hover:bg-blue-50"
        >
          Tháng này
        </button>
        <div className="flex flex-col gap-1 text-[12px] font-medium text-slate-600">
          <span>Team</span>
          <CustomSelect
            variant="filter"
            label="Team"
            value={team || ALL}
            allValue={ALL}
            options={teamOptions}
            emptyText="Không có team"
            onChange={(v) => go({ ...current, team: v === ALL ? "" : v })}
          />
        </div>
        <div className="flex flex-col gap-1 text-[12px] font-medium text-slate-600">
          <span>Khách</span>
          <CustomSelect
            variant="filter"
            label="Khách"
            value={customer || ALL}
            allValue={ALL}
            options={customerOptions}
            alwaysSearchable
            emptyText="Không tìm thấy khách"
            onChange={(v) => go({ ...current, customer: v === ALL ? "" : v })}
          />
        </div>
        {(team || customer) && (
          <button
            type="button"
            onClick={() => go({ ...current, team: "", customer: "" })}
            className="h-8 rounded-md px-2.5 text-[12px] font-medium text-slate-500 hover:bg-slate-100"
          >
            Xoá lọc
          </button>
        )}
        {pending && <span className="h-8 text-[12px] leading-8 text-slate-400">Đang tải…</span>}
      </div>
      {dateError && (
        <p role="alert" className="mt-2 text-[12px] font-medium text-red-600">
          {dateError}
        </p>
      )}
    </div>
  );
}
