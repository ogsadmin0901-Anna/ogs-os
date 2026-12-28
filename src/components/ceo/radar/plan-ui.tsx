"use client";

import "./plan-tab1.css";
import { useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { AlertTriangle, ChevronDown, RefreshCw } from "lucide-react";
import { CeoPeriodBar } from "@/components/ceo/ceo-period-bar";
import { useRadarFx } from "@/components/ceo/radar/radar-header";
import { RADAR_FX_OFF, RADAR_FX_ON } from "@/components/ceo/radar/radar-fx-model";
import { cn } from "@/lib/utils";

// Mảnh giao diện riêng của Tab 1 «Mục tiêu kinh doanh» (OGS-362 — dựng theo mockup Anna: CSS Tab 1 trong plan-tab1.css, mọi lớp `cp-*`
// chỉ có hiệu lực trong khung `.ceo-plan`). Không dùng cho Tab 2 «CEO Radar» (Tab 2 giữ radar-ui.tsx như cũ).

/** Đầu trang Tab 1 (.hero): eyebrow, tiêu đề, mô tả; bên phải (.period) = bộ chọn kỳ chung của OS + nút Làm mới. */
export function PlanHero({ period, today }: { period: string; today: string }) {
  const t = useTranslations("components.ceo.plan.hero");
  return (
    <section className="cp-hero" data-ceo-plan-hero>
      <div className="min-w-0">
        <span className="cp-eyebrow">{t("eyebrow")}</span>
        <h2 className="cp-title">{t("title")}</h2>
        <p>{t("desc")}</p>
      </div>
      <div className="cp-period">
        <CeoPeriodBar value={period} today={today} linked label={t("period")} />
        <PlanRefresh />
      </div>
    </section>
  );
}

/** «Làm mới»: máy chủ nạp lại số của kỳ đang chọn; thông số kịch bản đang kéo dở (chưa lưu) vẫn giữ (plan-screen.tsx). */
function PlanRefresh() {
  const t = useTranslations("components.ceo.plan.hero");
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="cp-btn"
      onClick={() => start(() => router.refresh())}
      disabled={pending}
      aria-busy={pending || undefined}
      data-ceo-plan-refresh
    >
      <RefreshCw size={14} aria-hidden className={cn(pending && "animate-spin motion-reduce:animate-none")} />
      {t("refresh")}
    </button>
  );
}

/** Banner xanh + vòng radar (.signal / .sweep). Vòng quét đứng yên khi người xem đã tắt hiệu ứng radar hoặc máy bật «giảm chuyển động». */
export function PlanBanner({ year, userId }: { year: number; userId: string }) {
  const t = useTranslations("components.ceo.plan.banner");
  const [fxOn] = useRadarFx(userId);
  return (
    <section className="cp-banner" data-ceo-plan-banner>
      <div className="min-w-0">
        <div className="cp-eyebrow">{t("eyebrow", { year })}</div>
        <h2>{t("title")}</h2>
        <p>{t("desc")}</p>
      </div>
      <div className="cp-signal" aria-hidden data-radar-fx={fxOn ? RADAR_FX_ON : RADAR_FX_OFF}>
        <div className="cp-sweep" />
        <i />
        <i />
        <strong>OGS</strong>
      </div>
    </section>
  );
}

/** 1 thẻ số (.kpi). `value` null → «Chưa có dữ liệu». `progress` = % độ dài thanh (kẹp 0–100). */
export function PlanKpi({
  id,
  label,
  value,
  emptyText,
  sub,
  progress,
  warning,
}: {
  id: string;
  label: string;
  value: string | null;
  emptyText: string;
  sub?: ReactNode;
  progress?: number | null;
  warning?: boolean;
}) {
  const width = progress === null || progress === undefined || !Number.isFinite(progress) ? null : Math.min(100, Math.max(0, progress));
  return (
    <div className="cp-kpi" data-plan-kpi={id}>
      <div className="cp-label">{label}</div>
      <div className={cn("cp-value", value === null && "cp-empty", value !== null && warning && "cp-warning")}>{value ?? emptyText}</div>
      {sub && <small>{sub}</small>}
      {width !== null && (
        <div className={cn("cp-progress", warning && "cp-warning")} aria-hidden>
          <b style={{ width: `${width}%` }} />
        </div>
      )}
    </div>
  );
}

/** Khối gập (.details): tên khối + dòng phụ + (A–C) dòng «Đang chỉnh: Kịch bản 0x · Tên»; `aside` = nhãn bên phải. */
export function PlanDetails({
  id,
  title,
  sub,
  editing,
  aside,
  open,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  sub: string;
  editing?: ReactNode;
  aside?: ReactNode;
  open: boolean;
  onToggle: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <details className="cp-details" data-plan-block={id} open={open} onToggle={(e) => onToggle((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>
        <span className="min-w-0">
          {title}
          <small className="cp-summary-sub">{sub}</small>
          {editing}
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {aside}
          <ChevronDown size={18} aria-hidden className="cp-chevron" />
        </span>
      </summary>
      <div className="cp-details-body">{children}</div>
    </details>
  );
}

/** Dòng nhỏ «Đang chỉnh: Kịch bản 0x · Tên» ở đầu khối A–C. */
export function PlanEditing({ scenario }: { scenario: string }) {
  const t = useTranslations("components.ceo.plan");
  return (
    <span className="cp-editing" data-plan-editing>
      {t("editing")} <b>{scenario}</b>
    </span>
  );
}

/** Báo lỗi đọc Finance trong khối + nút Thử lại (logic cũ, màu nền sáng). */
export function PlanAlert({ message, retryLabel, onRetry, retrying }: { message: string; retryLabel: string; onRetry: () => void; retrying: boolean }) {
  return (
    <div role="alert" data-screen-state="error" className="cp-alert">
      <AlertTriangle size={15} aria-hidden className="shrink-0" />
      <span className="min-w-0 flex-1">{message}</span>
      <button type="button" onClick={onRetry} disabled={retrying} className="cp-btn">
        <RefreshCw size={14} aria-hidden />
        {retryLabel}
      </button>
    </div>
  );
}

/** Ô của lưới tóm tắt (.scenario-summary): nhãn + số; `value` null → «Chưa có dữ liệu». */
export function PlanStat({ label, value, emptyText, sub, className }: { label: ReactNode; value: string | null; emptyText: string; sub?: string; className?: string }) {
  return (
    <div>
      <span>{label}</span>
      <b className={cn(value === null && "cp-empty", className)}>{value ?? emptyText}</b>
      {sub && <small>{sub}</small>}
    </div>
  );
}

/** Đang tải Tab 1 (Suspense): khung nền sáng giống bố cục banner → 4 thẻ số → khối gập, không có số. */
export function PlanSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="ceo-plan">
      <span className="sr-only">{label}</span>
      <div className="cp-skel mb-[18px] h-[140px] animate-pulse rounded-[18px] motion-reduce:animate-none" />
      <div className="cp-kpis">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="cp-skel h-[112px] animate-pulse rounded-[14px] motion-reduce:animate-none" />
        ))}
      </div>
      <div className="cp-skel mb-[18px] h-12 animate-pulse motion-reduce:animate-none" />
      {[0, 1, 2].map((i) => (
        <div key={i} className="cp-skel mb-3 h-16 animate-pulse rounded-[16px] motion-reduce:animate-none" />
      ))}
    </div>
  );
}
