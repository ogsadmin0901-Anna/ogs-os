"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { ReactNode } from "react";
import { AlertTriangle, Inbox, Lock, RefreshCw, SearchX } from "lucide-react";
import { SAFE_PAGE } from "@/lib/screen-state-model";
import { LIB_FORMAT_NS, staleText } from "@/components/i18n/lib-format";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// 5 trạng thái màn hình dùng chung (OGS-63 mục 5) cho CRM, Việc của tôi, Dự án (và Tổng quan CEO khi có):
//  - ScreenLoading: khung chờ — KHÔNG hiện số (không ai đọc nhầm số 0 lúc đang tải).
//  - ScreenEmpty: tải xong, không lọc, rỗng — gợi ý bước tiếp + nút Tạo (chỉ truyền khi người xem có quyền).
//  - ScreenNoResults: tải xong, đang lọc, rỗng — nút "Xoá bộ lọc".
//  - ScreenError (tải lần đầu lỗi) / StaleDataNotice (đã có số cũ trong phiên: giữ số + cờ "Số liệu cũ – cập nhật lúc hh:mm") + Thử lại.
//  - ScreenForbidden: máy chủ từ chối — không hiện nội dung / tên bản ghi, nút về trang an toàn (Việc của tôi).
// Chọn trạng thái: resolveScreenState (src/lib/screen-state-model.ts). Dữ liệu tải ở client: useSessionSync (src/hooks/use-session-sync.ts).

const FRAME = "rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-10 text-center sm:px-10";
const BUTTON =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 focus-visible:ring-offset-2 disabled:opacity-60";
const GHOST = `${BUTTON} text-blue-700 hover:bg-blue-50 active:bg-blue-100`;
const SOLID = `${BUTTON} bg-blue-600 text-white hover:bg-blue-700`;

function Bone({ className = "" }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-slate-200/70 motion-reduce:animate-none", className)} />;
}

function StateIcon({ tone, children }: { tone: "blue" | "slate" | "red" | "amber"; children: ReactNode }) {
  const tones = {
    blue: "bg-blue-50 text-blue-600",
    slate: "bg-slate-100 text-slate-500",
    red: "bg-rose-50 text-rose-600",
    amber: "bg-amber-50 text-amber-700",
  } as const;
  return (
    <span aria-hidden className={cn("mx-auto flex h-11 w-11 items-center justify-center rounded-xl", tones[tone])}>
      {children}
    </span>
  );
}

export type ScreenLoadingVariant = "list" | "table" | "cards" | "page";

/** Đang tải: khung chờ theo dáng màn (danh sách / bảng / thẻ / cả trang). Không có chữ số nào. */
export function ScreenLoading({
  variant = "list",
  rows = 5,
  label: labelProp,
  className,
}: {
  variant?: ScreenLoadingVariant;
  rows?: number;
  label?: string;
  className?: string;
}) {
  const t = useTranslations("components.screenState");
  const label = labelProp ?? t("dangTai");
  return (
    <div role="status" aria-busy="true" aria-live="polite" data-screen-state="loading" className={cn("space-y-3", className)}>
      <span className="sr-only">{label}</span>
      {variant === "page" && (
        <div className="flex items-center justify-between gap-3">
          <div className="space-y-2">
            <Bone className="h-5 w-40" />
            <Bone className="h-4 w-72 max-w-full" />
          </div>
          <Bone className="h-9 w-28 rounded-lg" />
        </div>
      )}
      {(variant === "page" || variant === "table") && (
        <div className="flex flex-wrap gap-2">
          <Bone className="h-8 w-32 max-w-full" />
          <Bone className="h-8 w-28 max-w-full" />
          <Bone className="h-8 w-40 max-w-full" />
        </div>
      )}
      {variant === "cards" ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="space-y-2 rounded-xl border border-slate-200/80 bg-white p-4">
              <Bone className="h-3.5 w-24" />
              <Bone className="h-7 w-16" />
            </div>
          ))}
        </div>
      ) : (
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 bg-white">
          {variant === "table" && (
            <div className="flex gap-4 bg-slate-50/80 px-4 py-3">
              <Bone className="h-3 w-24" />
              <Bone className="h-3 w-20" />
              <Bone className="h-3 w-16" />
            </div>
          )}
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-3">
              <div className="flex-1 space-y-1.5">
                <Bone className="h-3.5 w-2/3" />
                <Bone className="h-3 w-1/3" />
              </div>
              <Bone className="h-3.5 w-20" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Chưa có dữ liệu (không lọc mà rỗng): gợi ý bước tiếp; `action` = nút Tạo — chỉ truyền khi người xem có quyền. */
export function ScreenEmpty({
  title,
  hint,
  icon,
  action,
  className,
}: {
  title: string;
  hint?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <section data-screen-state="empty" className={cn(FRAME, "py-12", className)}>
      <StateIcon tone="blue">{icon ?? <Inbox size={22} />}</StateIcon>
      <h2 className="mt-4 text-[15px] font-semibold text-slate-900">{title}</h2>
      {hint && <p className="mx-auto mt-2 max-w-[520px] text-[13px] leading-relaxed text-slate-600">{hint}</p>}
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </section>
  );
}

/** Không có kết quả (đang lọc mà rỗng): nút "Xoá bộ lọc". */
export function ScreenNoResults({
  title: titleProp,
  hint,
  onClear,
  clearLabel,
  className,
}: {
  title?: string;
  hint?: ReactNode;
  onClear?: () => void;
  /** Chữ nút xoá lọc (thiếu = "Xoá bộ lọc"). */
  clearLabel?: string;
  className?: string;
}) {
  const t = useTranslations("components.screenState");
  const title = titleProp ?? t("khongCoKetQua");
  return (
    <section data-screen-state="no-results" className={cn(FRAME, className)}>
      <StateIcon tone="slate">
        <SearchX size={20} />
      </StateIcon>
      <p className="mt-3 text-[14px] font-semibold text-slate-900">{title}</p>
      {hint && <p className="mx-auto mt-1.5 max-w-[480px] text-[13px] text-slate-600">{hint}</p>}
      {onClear && (
        <button type="button" data-screen-clear-filters onClick={onClear} className={cn(GHOST, "mt-3")}>
          {clearLabel ?? t("xoaBoLoc")}
        </button>
      )}
    </section>
  );
}

function RetryButton({ onRetry, retrying, solid }: { onRetry: () => void; retrying?: boolean; solid?: boolean }) {
  const t = useTranslations("components.screenState");
  return (
    <button type="button" data-screen-retry onClick={onRetry} disabled={retrying} className={solid ? SOLID : GHOST}>
      <RefreshCw size={14} aria-hidden className={cn(retrying && "animate-spin motion-reduce:animate-none")} />
      {retrying ? t("dangThuLai") : t("thuLai")}
    </button>
  );
}

/** Lỗi tải lần đầu (chưa có số nào trong phiên): báo lỗi + Thử lại. */
export function ScreenError({
  title: titleProp,
  message: messageProp,
  onRetry,
  retrying,
  className,
}: {
  title?: string;
  message?: ReactNode;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
}) {
  const t = useTranslations("components.screenState");
  const title = titleProp ?? t("khongTaiDuocDuLieu");
  const message = messageProp ?? t("ketNoiToiMayChu");
  return (
    <section role="alert" data-screen-state="error" className={cn(FRAME, "border-solid border-rose-200", className)}>
      <StateIcon tone="red">
        <AlertTriangle size={20} />
      </StateIcon>
      <h2 className="mt-3 text-[15px] font-semibold text-slate-900">{title}</h2>
      <p className="mx-auto mt-1.5 max-w-[480px] text-[13px] leading-relaxed text-slate-600">{message}</p>
      {onRetry && (
        <div className="mt-4 flex justify-center">
          <RetryButton onRetry={onRetry} retrying={retrying} solid />
        </div>
      )}
    </section>
  );
}

/** Lỗi tải lần đầu ở trang dựng phía máy chủ: Thử lại = tải lại dữ liệu của trang (router.refresh) — dùng được từ Server Component. */
export function ScreenErrorRefresh(props: { title?: string; message?: ReactNode; className?: string }) {
  const router = useRouter();
  const [retrying, startRetry] = useTransition();
  return <ScreenError {...props} retrying={retrying} onRetry={() => startRetry(() => router.refresh())} />;
}

/** Lỗi đồng bộ khi đã có số cũ trong phiên: giữ số, gắn cờ "Số liệu cũ – cập nhật lúc hh:mm" + Thử lại. Đặt ngay trên phần số liệu. */
export function StaleDataNotice({
  updatedAt,
  detail: detailProp,
  onRetry,
  retrying,
  className,
}: {
  /** Lần làm mới thành công cuối (ms) — chỉ trong phiên đang mở. */
  updatedAt: number;
  /** Câu nói rõ phần nào là số cũ (mặc định: cả màn). */
  detail?: string;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
}) {
  const t = useTranslations("components.screenState");
  const tLib = useTranslations(LIB_FORMAT_NS);
  const detail = detailProp ?? t("khongTaiLaiDuocDang");
  return (
    <div
      role="status"
      data-screen-state="stale"
      className={cn("flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900", className)}
    >
      <AlertTriangle size={15} aria-hidden className="shrink-0 text-amber-700" />
      <span className="font-medium">{staleText(tLib, updatedAt)}</span>
      <span className="text-amber-800">· {detail}</span>
      {onRetry && (
        <span className="ml-auto">
          <RetryButton onRetry={onRetry} retrying={retrying} />
        </span>
      )}
    </div>
  );
}

/** Lỗi tải 1 phần số liệu (phần còn lại của màn vẫn dùng được), chưa có số cũ nào trong phiên: dòng báo lỗi gọn + Thử lại. */
export function InlineLoadError({
  message,
  onRetry,
  retrying,
  className,
}: {
  message: string;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
}) {
  return (
    <div
      role="alert"
      data-screen-state="error"
      className={cn("flex flex-wrap items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-900", className)}
    >
      <AlertTriangle size={15} aria-hidden className="shrink-0 text-rose-700" />
      <span>{message}</span>
      {onRetry && (
        <span className="ml-auto">
          <RetryButton onRetry={onRetry} retrying={retrying} />
        </span>
      )}
    </div>
  );
}

/** Nút "Làm mới" của màn dựng sẵn ở máy chủ: tải lại số liệu ở client (useSeededSync) — lỗi thì giữ số cũ + cờ. */
export function RefreshButton({ onRefresh, refreshing, className }: { onRefresh: () => void; refreshing?: boolean; className?: string }) {
  const t = useTranslations("components.screenState");
  return (
    <button type="button" data-screen-refresh onClick={onRefresh} disabled={refreshing} className={cn(GHOST, "text-slate-700 hover:bg-slate-100", className)}>
      <RefreshCw size={14} aria-hidden className={cn(refreshing && "animate-spin motion-reduce:animate-none")} />
      {refreshing ? t("dangLamMoi") : t("lamMoi")}
    </button>
  );
}

/** Không có quyền: không hiện nội dung hay tên bản ghi; nút về trang an toàn (Việc của tôi). */
export function ScreenForbidden({
  title: titleProp,
  message: messageProp,
  className,
}: {
  title?: string;
  /** Câu báo của máy chủ (ActionError) — không chứa tên bản ghi. */
  message?: ReactNode;
  className?: string;
}) {
  const t = useTranslations("components.screenState");
  const tLib = useTranslations(LIB_FORMAT_NS);
  const title = titleProp ?? t("banKhongCoQuyenXem");
  const message = messageProp ?? t("neuCanXemHayNho");
  return (
    <section role="status" data-screen-state="forbidden" className={cn(FRAME, "border-solid border-slate-200", className)}>
      <StateIcon tone="amber">
        <Lock size={20} />
      </StateIcon>
      <h2 className="mt-3 text-[15px] font-semibold text-slate-900">{title}</h2>
      <p className="mx-auto mt-1.5 max-w-[480px] text-[13px] leading-relaxed text-slate-600">{message}</p>
      <div className="mt-4 flex justify-center">
        <Link href={SAFE_PAGE.href} data-screen-safe-link className={GHOST}>
          {tLib("safePage")}
        </Link>
      </div>
    </section>
  );
}
