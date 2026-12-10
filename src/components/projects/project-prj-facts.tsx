"use client";

import Link from "next/link";
import { Building2, Flag } from "lucide-react";
import { EMPTY_VALUE, formatYmd } from "@/lib/projects/format";
import { progressPct } from "@/lib/projects/model";
import type { ProjectSummary } from "@/lib/projects/types";
import { cn } from "@/lib/utils";
import { FOCUS } from "./project-ui";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";

// Thông tin PRJ-01 (OGS-35) dùng chung cho dòng dự án (danh sách) và đầu trang dự án: mã PRJ###, khách / "Nội bộ", số việc
// mở / xong / quá hạn, tiến độ ghi rõ "theo task" (Xong / (tổng − Hủy)), mốc tiếp theo (mốc bàn giao gần nhất của Epic chưa xong).

const customerHref = (spaceId: string, id: string) => `/spaces/${spaceId}/customers/${id}`;

/** Mã PRJ### (nhỏ, chữ đơn cách) — ẩn khi dự án chưa đánh số. */
export function ProjectCodeTag({ code, className }: { code: string | null; className?: string }) {
  if (!code) return null;
  return (
    <span data-project-code className={cn("shrink-0 rounded bg-slate-100 px-1.5 py-px font-mono text-[11px] font-semibold text-slate-600", className)}>
      {code}
    </span>
  );
}

/** Khách chính / "Nội bộ" / "Chưa gắn khách". */
export function ProjectCustomerText({ p }: { p: Pick<ProjectSummary, "isInternal" | "customer"> }) {
  const t = useTranslations("components.projects.projectPrjFacts");
  if (p.isInternal) {
    return (
      <span data-project-customer="internal" className="inline-flex items-center gap-1 font-medium text-slate-700">
        <Building2 size={12} aria-hidden className="text-slate-500" /> {t("noiBo")}
      </span>
    );
  }
  if (!p.customer) return <span className="text-slate-500">{t("chuaGanKhach")}</span>;
  const c = p.customer;
  return (
    <span data-project-customer={c.id} className="inline-flex min-w-0 items-center gap-1">
      <Building2 size={12} aria-hidden className="shrink-0 text-slate-500" />
      <Link href={customerHref(c.spaceId, c.id)} className={cn("min-w-0 truncate rounded text-slate-700 hover:text-blue-700 hover:underline", FOCUS)} title={c.code ? `${c.code} · ${c.name}` : c.name}>
        {c.name}
      </Link>
      {c.more > 0 && <span className="shrink-0 text-slate-500">+{c.more}</span>}
    </span>
  );
}

/** "Mở 3 · Xong 5 · Quá hạn 1" (Hủy không tính). */
export function ProjectTaskCounts({ p }: { p: Pick<ProjectSummary, "taskOpen" | "taskDone" | "taskOverdue" | "taskTotal"> }) {
  const t = useTranslations("components.projects.projectPrjFacts");
  if (p.taskTotal === 0 && p.taskOverdue === 0) return <span className="tabular-nums">{t("chuaCoViec")}</span>;
  return (
    <span data-project-task-counts className="tabular-nums">
      {t("mo")} <span className="font-semibold text-slate-800">{p.taskOpen}</span>
      {t("xong")} <span className="font-semibold text-slate-800">{p.taskDone}</span>
      {" · "}
      <span className={p.taskOverdue > 0 ? "font-semibold text-red-700" : undefined}>{t("quaHan", { taskOverdue: p.taskOverdue })}</span>
    </span>
  );
}

/** "Tiến độ theo task: 60%". */
export function ProjectTaskProgress({ p }: { p: Pick<ProjectSummary, "taskDone" | "taskTotal"> }) {
  const t = useTranslations("components.projects.projectPrjFacts");
  const pct = p.taskTotal > 0 ? progressPct(p.taskDone, p.taskTotal) : null;
  return (
    <span data-project-progress title={t("tienDoTheoTaskSo")} className="tabular-nums">
      {t("tienDoTheoTask")} <span className="font-semibold text-slate-800">{pct === null ? EMPTY_VALUE : `${pct}%`}</span>
    </span>
  );
}

/** "Mốc tiếp: <Epic> · 20/12" — không có thì "Chưa có mốc". */
export function ProjectNextMilestone({ p }: { p: Pick<ProjectSummary, "nextMilestone"> }) {
  const locale = useAppLocale();
  const t = useTranslations("components.projects.projectPrjFacts");
  const m = p.nextMilestone;
  if (!m) return <span className="text-slate-500">{t("chuaCoMocBanGiao")}</span>;
  return (
    <span data-project-milestone className="inline-flex min-w-0 items-center gap-1" title={t("mocBanGiaoGanNhat", { title: m.title })}>
      <Flag size={12} aria-hidden className="shrink-0 text-amber-600" />
      <span className="shrink-0">{t("mocTiep")}</span>
      <span className="min-w-0 max-w-[200px] truncate text-slate-800">{m.title}</span>
      <span className="shrink-0 font-semibold tabular-nums text-slate-800">{formatYmd(m.date, true, locale)}</span>
    </span>
  );
}
