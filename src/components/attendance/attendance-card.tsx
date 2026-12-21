"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { SectionCard } from "@/components/os/os-ui";
import { InlineLoadError, ScreenLoading } from "@/components/screen-state";
import { AttendanceToday } from "@/components/attendance/attendance-today";
import { useAttendance } from "@/components/attendance/use-attendance";
import { V63_HREF } from "@/lib/app-shell/v63-nav-model";

// Thẻ Check IN / OUT dùng chung (OGS-194) — gắn vào Trang chủ Manager / Staff (/overview/home), Finance (/overview/finance), People
// (/overview/people). KHÔNG gắn vào Trang chủ CEO (/overview/ceo — AC4); CEO chấm công ở /attendance.

export function AttendanceCard() {
  const t = useTranslations("components.attendance");
  const { data, loading, loadFailed, busy, actionError, reload, act } = useAttendance(null);

  return (
    <SectionCard
      id="attendance-card"
      title={t("cardTitle")}
      action={
        <Link href={V63_HREF.attendance} className="text-[13px] font-medium text-os-accent hover:underline">
          {t("viewHistory")}
        </Link>
      }
    >
      {data ? (
        <AttendanceToday today={data.today} busy={busy} actionError={actionError} onAct={(kind) => void act(kind)} compact />
      ) : loading ? (
        <ScreenLoading rows={1} />
      ) : loadFailed ? (
        <InlineLoadError message={t("loadError")} onRetry={() => void reload()} />
      ) : null}
    </SectionCard>
  );
}
