"use client";

import { useId } from "react";
import { Bot, Unplug } from "lucide-react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/components/i18n/use-format";
import { CONNECTOR_APP, type ConnectorApp } from "@/lib/mcp/connector-app-model";
import type { AiConnectionView } from "@/lib/mcp/ai-connections-model";

// OGS-435: phần "Kết nối AI" của màn Người dùng — chỉ CEO nhận dữ liệu (máy chủ). Chip ở bảng + khối trong khung chi tiết. Không hiện mã
// kết nối, token, client_id — chỉ tên AI, ngày kết nối, lần dùng gần nhất.

/** Tên AI theo ngôn ngữ giao diện (Claude / ChatGPT giữ nguyên; AI lạ → "Kết nối AI"). */
export function useAiAppName(): (app: ConnectorApp) => string {
  const t = useTranslations("components.users.userManagement");
  return (app) => (app === CONNECTOR_APP.unknown ? t("aiUnknownApp") : app);
}

/** Ô "Kết nối AI" của 1 dòng bảng: chip từng AI (xuống dòng khi hẹp), hoặc "Chưa kết nối". */
export function AiConnectionChips({ connections }: { connections: readonly AiConnectionView[] | undefined }) {
  const t = useTranslations("components.users.userManagement");
  const appName = useAiAppName();
  if (!connections?.length) return <span className="text-[12px] text-slate-400">{t("aiNotConnected")}</span>;
  return (
    <div className="flex max-w-[220px] flex-wrap gap-1">
      {connections.map((c) => (
        <span
          key={c.id}
          className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700"
        >
          <Bot className="size-3" aria-hidden />
          {appName(c.app)}
        </span>
      ))}
    </div>
  );
}

/** Khối "Kết nối AI" trong khung chi tiết người dùng: mỗi dòng tên AI, ngày kết nối, lần dùng gần nhất + nút Ngắt. */
export function AiConnectionsBlock({
  connections,
  busyId,
  onDisconnect,
}: {
  connections: readonly AiConnectionView[];
  /** Kết nối đang ngắt (khoá nút). */
  busyId: string | null;
  onDisconnect: (connection: AiConnectionView) => void;
}) {
  const t = useTranslations("components.users.userManagement");
  const fmt = useFormat();
  const appName = useAiAppName();
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="min-w-0 rounded-xl border border-slate-200 bg-white">
      <div className="border-b border-slate-100 px-4 py-2.5">
        <h3 id={headingId} className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-800">
          <Bot className="size-4 text-slate-400" aria-hidden />
          {t("aiBlockTitle")}
        </h3>
        <p className="mt-0.5 text-[12px] leading-snug text-slate-500">{t("aiNote")}</p>
      </div>
      {connections.length === 0 ? (
        <p className="px-4 py-4 text-center text-[13px] text-slate-500">{t("aiNotConnected")}</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {connections.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-4 py-2.5">
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-[13px] font-semibold text-slate-800">{appName(c.app)}</p>
                <p className="text-[12px] leading-snug text-slate-500">
                  {t("aiConnectedAt", { date: fmt.date(c.connectedAt) })}
                  <span aria-hidden> · </span>
                  {c.lastUsedAt ? t("aiLastUsed", { date: fmt.dateTime(c.lastUsedAt) }) : t("aiNeverUsed")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onDisconnect(c)}
                disabled={busyId !== null}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-red-200 px-3 text-[13px] font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
              >
                <Unplug className="size-3.5" aria-hidden />
                {busyId === c.id ? t("aiDisconnecting") : t("aiDisconnect")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
