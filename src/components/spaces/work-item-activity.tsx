"use client";

import { formatDate } from "@/lib/format-date";
import { VIA_CLAUDE_FIELD } from "@/lib/mcp/via-claude";
import { RELEASE_FIELD } from "@/lib/agent/release-model";
import { historyFieldKey } from "@/lib/work-item-history-model";
import { useAppLocale } from "@/components/i18n/use-format";
import { useTranslations } from "next-intl";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";

interface Activity {
  id: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  createdAt: Date;
  user: { id: string; name: string; avatarUrl?: string | null };
}

// OGS-279: tên trường theo ngôn ngữ tài khoản (lib/work-item-history-model.ts → components.spaces.workItemHistory), không viết cứng.
export function WorkItemActivityLog({ activities }: { activities: Activity[] }) {
  const t = useTranslations("components.spaces.workItemHistory");
  const locale = useAppLocale();
  if (activities.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-6 text-slate-300">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 8v4l3 3" /><circle cx="12" cy="12" r="10" /></svg>
        <span className="text-[13px] mt-1.5">{t("noActivityYet")}</span>
      </div>
    );
  }

  return (
    <div>
      {/* Activity header */}
      <div className="flex items-center gap-1.5 mb-3 text-[12px] font-semibold text-slate-500">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12" /></svg>
        {t("activity")}
      </div>
      <div className="space-y-0">
        {activities.map((a) => {
          const key = historyFieldKey(a.field);
          const label = key ? t(key) : a.field;
          // Thao tác qua connector Claude (src/lib/mcp/tools.ts): 1 dòng "… thao tác qua Claude: Sửa trạng thái, người làm".
          const viaClaude = a.field === VIA_CLAUDE_FIELD;
          // Repo của việc lên production (src/lib/agent/release.ts): 1 dòng "Đã phát hành — arena-qms abc1234".
          const released = a.field === RELEASE_FIELD;
          return (
            <div key={a.id} className="flex gap-3 border-l-[3px] border-blue-200 py-2.5 pl-4 ml-3">
              <UserCardTrigger userId={a.user.id} name={a.user.name} className="-ml-[18px] shrink-0 self-start">
                <UserAvatar name={a.user.name} avatarUrl={a.user.avatarUrl} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-slate-100 to-slate-200 text-[9px] font-bold text-slate-600 shadow-sm" />
              </UserCardTrigger>
              <div className="min-w-0 flex-1">
                <p className="break-words text-[13px] text-slate-700 leading-relaxed">
                  <UserCardTrigger userId={a.user.id} name={a.user.name}><span className="font-semibold hover:underline">{a.user.name}</span></UserCardTrigger>
                  {released ? (
                    <>
                      {" · "}
                      <span className="inline-flex items-center rounded-md border border-orange-100 bg-orange-50 px-1.5 py-0.5 text-[11px] font-semibold text-orange-700">{a.newValue}</span>
                    </>
                  ) : viaClaude ? (
                    <>
                      {` ${t("viaClaude")} `}
                      <span className="inline-flex items-center rounded-md border border-violet-100 bg-violet-50 px-1.5 py-0.5 text-[11px] font-semibold text-violet-700">Claude</span>
                      {a.newValue && <>: {a.newValue}</>}
                    </>
                  ) : (
                    <>
                      {` ${t("changed")} `}
                      <span className="font-semibold">{label}</span>
                      {a.oldValue && <> {t("from")} <span className="inline-flex items-center rounded-md bg-red-50 border border-red-100 px-1.5 py-0.5 text-[11px] font-semibold text-red-600">{a.oldValue}</span></>}
                      {a.newValue && <> {t("to")} <span className="inline-flex items-center rounded-md bg-green-50 border border-green-100 px-1.5 py-0.5 text-[11px] font-semibold text-green-600">{a.newValue}</span></>}
                    </>
                  )}
                </p>
                <p className="text-[12px] text-slate-400 italic mt-0.5">{formatDate(a.createdAt, locale)}</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
