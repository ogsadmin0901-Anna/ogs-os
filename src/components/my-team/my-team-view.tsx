"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { RotateCw, Users } from "lucide-react";
import { UserAvatar } from "@/components/ui/user-avatar";
import { MY_TEAM_API, hasOverdue, type MyTeamMember, type MyTeamResponse } from "@/lib/my-team/my-team-model";
import { cn } from "@/lib/utils";

// Team của tôi (OGS-224) — chỉ xem: mỗi dòng ảnh đại diện · tên (dài thì cắt "…") · 3 số Đang làm · Quá hạn (> 0 tô màu cảnh báo) ·
// Xong tuần này. Đọc GET /api/team (máy chủ chặn vai khác Manager). Đang tải = khung xương; lỗi = thông báo + nút Thử lại; không ai =
// trạng thái trống kèm gợi ý nhờ People gán quản lý trực tiếp. Rộng 390px: 3 số xuống dòng dưới tên, không tràn.

type State = { kind: "loading" } | { kind: "error" } | { kind: "ready"; members: MyTeamMember[] };

async function fetchTeam(): Promise<State> {
  try {
    const res = await fetch(MY_TEAM_API, { cache: "no-store" });
    if (!res.ok) return { kind: "error" };
    const body = (await res.json()) as MyTeamResponse;
    return { kind: "ready", members: Array.isArray(body.members) ? body.members : [] };
  } catch {
    return { kind: "error" };
  }
}

export function MyTeamView() {
  const t = useTranslations("components.myTeam");
  const [state, setState] = useState<State>({ kind: "loading" });

  const load = useCallback(() => {
    setState({ kind: "loading" });
    void fetchTeam().then(setState);
  }, []);

  useEffect(() => {
    let alive = true;
    void fetchTeam().then((s) => alive && setState(s));
    return () => {
      alive = false;
    };
  }, []);

  if (state.kind === "loading") return <MyTeamSkeleton label={t("dangTai")} />;
  if (state.kind === "error")
    return (
      <div role="alert" data-my-team-state="error" className="rounded-xl border border-os-line bg-os-surface p-5 text-center">
        <p className="text-[14px] text-os-ink">{t("loi")}</p>
        <button
          type="button"
          onClick={load}
          className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-os-line px-3 text-[13px] font-medium text-os-ink hover:bg-os-page focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40 md:min-h-9"
        >
          <RotateCw size={14} aria-hidden />
          {t("thuLai")}
        </button>
      </div>
    );
  if (state.members.length === 0)
    return (
      <div data-my-team-state="empty" className="rounded-xl border border-os-line bg-os-surface px-5 py-10 text-center">
        <Users size={28} strokeWidth={1.5} className="mx-auto text-os-muted" aria-hidden />
        <p className="mt-3 text-[14px] font-semibold text-os-ink">{t("trongTieuDe")}</p>
        <p className="mx-auto mt-1 max-w-md text-[13px] text-os-muted">{t("trongGoiY")}</p>
      </div>
    );

  return (
    <section aria-label={t("danhSach")} className="min-w-0 rounded-xl border border-os-line bg-os-surface">
      <p className="border-b border-os-line px-4 py-2.5 text-[12px] text-os-muted">{t("soNguoi", { count: state.members.length })}</p>
      <ul className="divide-y divide-os-line">
        {state.members.map((m) => (
          <MemberRow key={m.userId} m={m} />
        ))}
      </ul>
    </section>
  );
}

function MemberRow({ m }: { m: MyTeamMember }) {
  const t = useTranslations("components.myTeam");
  const warn = hasOverdue(m);
  return (
    <li data-my-team-member={m.userId} className="flex min-w-0 flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <UserAvatar name={m.name} avatarUrl={m.avatarUrl} className="h-9 w-9 shrink-0 rounded-full bg-os-accent-soft text-[12px] font-semibold text-os-accent-ink" />
        <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-os-ink" title={m.name}>
          {m.name}
        </span>
      </div>
      <dl className="grid shrink-0 grid-cols-3 gap-2 pl-[46px] sm:w-[330px] sm:pl-0">
        <Stat label={t("dangLam")} value={m.active} />
        <Stat label={t("quaHan")} value={m.overdue} warn={warn} />
        <Stat label={t("xongTuanNay")} value={m.doneThisWeek} />
      </dl>
    </li>
  );
}

function Stat({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <div
      data-warn={warn || undefined}
      className={cn("min-w-0 rounded-lg px-2 py-1.5 text-center", warn ? "bg-os-danger/10 text-os-danger" : "bg-os-page text-os-ink")}
    >
      <dt className={cn("truncate text-[11px]", warn ? "text-os-danger" : "text-os-muted")}>{label}</dt>
      <dd className="text-[16px] font-semibold tabular-nums leading-tight">{value}</dd>
    </div>
  );
}

function MyTeamSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} data-my-team-state="loading" className="rounded-xl border border-os-line bg-os-surface">
      <div className="border-b border-os-line px-4 py-2.5">
        <div className="h-3 w-16 animate-pulse rounded bg-os-page" />
      </div>
      <ul className="divide-y divide-os-line">
        {[0, 1, 2].map((i) => (
          <li key={i} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
            <div className="flex flex-1 items-center gap-2.5">
              <div className="h-9 w-9 shrink-0 animate-pulse rounded-full bg-os-page" />
              <div className="h-3.5 w-36 max-w-full animate-pulse rounded bg-os-page" />
            </div>
            <div className="grid grid-cols-3 gap-2 pl-[46px] sm:w-[330px] sm:pl-0">
              {[0, 1, 2].map((j) => (
                <div key={j} className="h-11 animate-pulse rounded-lg bg-os-page" />
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
