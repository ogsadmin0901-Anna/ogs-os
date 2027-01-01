"use client";

import { useId } from "react";
import { LogOut, MonitorSmartphone } from "lucide-react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/components/i18n/use-format";
import type { LoginSessionView } from "@/lib/users/login-session-model";

// OGS-436: phần "Phiên đăng nhập" của màn Người dùng — chỉ CEO nhận dữ liệu (máy chủ). Ô ở bảng (có / không có phiên mở, mấy phiên) + khối
// trong khung chi tiết. Không hiện token, mã phiên — chỉ thiết bị, lúc đăng nhập, lần hoạt động gần nhất. Không gắn nhãn "AI" cho phiên nào.

/** Tên thiết bị hiện ra (không nhận ra → "Không rõ thiết bị"). */
export function useSessionDeviceName(): (session: LoginSessionView) => string {
  const t = useTranslations("components.users.userManagement");
  return (session) => session.device ?? t("sessionUnknownDevice");
}

/** Ô "Phiên đăng nhập" của 1 dòng bảng: chấm xanh + "N phiên", hoặc "Không có phiên". */
export function LoginSessionCell({ sessions }: { sessions: readonly LoginSessionView[] | undefined }) {
  const t = useTranslations("components.users.userManagement");
  const count = sessions?.length ?? 0;
  if (count === 0) return <span className="whitespace-nowrap text-[12px] text-slate-400">{t("sessionNone")}</span>;
  return (
    <span
      title={t("sessionOpenTitle", { count })}
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-semibold text-green-700"
    >
      <span className="size-1.5 rounded-full bg-green-500" aria-hidden />
      {t("sessionCount", { count })}
    </span>
  );
}

/** Khối "Phiên đăng nhập" trong khung chi tiết: mỗi phiên thiết bị, lúc đăng nhập, lần hoạt động gần nhất + nút Đăng xuất. */
export function LoginSessionsBlock({
  sessions,
  busyId,
  onRevoke,
}: {
  sessions: readonly LoginSessionView[];
  /** Phiên đang đăng xuất (khoá nút). */
  busyId: string | null;
  onRevoke: (session: LoginSessionView) => void;
}) {
  const t = useTranslations("components.users.userManagement");
  const fmt = useFormat();
  const deviceName = useSessionDeviceName();
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="min-w-0 rounded-xl border border-slate-200 bg-white">
      <div className="border-b border-slate-100 px-4 py-2.5">
        <h3 id={headingId} className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-800">
          <MonitorSmartphone className="size-4 text-slate-400" aria-hidden />
          {t("sessionBlockTitle")}
        </h3>
        <p className="mt-0.5 text-[12px] leading-snug text-slate-500">{t("sessionNote")}</p>
      </div>
      {sessions.length === 0 ? (
        <p className="px-4 py-4 text-center text-[13px] text-slate-500">{t("sessionNone")}</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {sessions.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-4 py-2.5" data-session-current={s.current || undefined}>
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-semibold text-slate-800">
                  <span className="break-words">{deviceName(s)}</span>
                  {s.current && (
                    <span className="inline-flex items-center rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                      {t("sessionCurrent")}
                    </span>
                  )}
                </p>
                <p className="text-[12px] leading-snug text-slate-500">
                  {s.loginAt ? t("sessionLoginAt", { date: fmt.dateTime(s.loginAt) }) : t("sessionLoginUnknown")}
                  <span aria-hidden> · </span>
                  {t("sessionLastSeen", { date: fmt.dateTime(s.lastSeenAt) })}
                </p>
              </div>
              {!s.current && (
                <button
                  type="button"
                  onClick={() => onRevoke(s)}
                  disabled={busyId !== null}
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-red-200 px-3 text-[13px] font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                >
                  <LogOut className="size-3.5" aria-hidden />
                  {busyId === s.id ? t("sessionRevoking") : t("sessionRevoke")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
