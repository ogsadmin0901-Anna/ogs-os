"use client";

import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { getSpaceMeetingSettings, setSpaceRequireMeetingMinutes, type SpaceMeetingSettings } from "@/actions/meeting-recordings";
import { actionErrorMessage } from "@/lib/action-error";

// Cài đặt space → công tắc "Bắt buộc ghi biên bản AI" (OGS-165). Mọi thành viên thấy trạng thái; chỉ quản trị space bật / tắt được
// (server kiểm lại "space.manage" — người khác bị từ chối bằng ActionError).

export function MeetingMinutesSetting({ spaceId }: { spaceId: string }) {
  const t = useTranslations("components.spaces.meetingMinutesSetting");
  const [settings, setSettings] = useState<SpaceMeetingSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const labelId = useId();
  const hintId = useId();

  useEffect(() => {
    let alive = true;
    getSpaceMeetingSettings(spaceId)
      .then((value) => alive && setSettings(value))
      .catch((err) => toast.error(actionErrorMessage(err, t("khongTaiDuocCaiDat"))));
    return () => {
      alive = false;
    };
  }, [spaceId, t]);

  if (!settings) return null;

  const change = async (value: boolean) => {
    setSaving(true);
    try {
      setSettings(await setSpaceRequireMeetingMinutes(spaceId, value));
      toast.success(value ? t("daBat") : t("daTat"));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongLuuDuoc")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="border-0 bg-white shadow-none" data-meeting-minutes-setting>
      <CardContent className="flex items-start justify-between gap-4 py-4">
        <div className="min-w-0">
          <p id={labelId} className="text-[13px] font-semibold text-slate-800">
            {t("batBuocGhiBienBanAi")}
          </p>
          <p id={hintId} className="mt-0.5 text-[12px] text-slate-500">
            {t("moTa")}
          </p>
          {!settings.canManage && <p className="mt-1 text-[12px] text-slate-400">{t("chiQuanTriDoi")}</p>}
        </div>
        <Switch
          checked={settings.requireMeetingMinutes}
          onChange={(value) => void change(value)}
          disabled={saving || !settings.canManage}
          aria-labelledby={labelId}
          aria-describedby={hintId}
        />
      </CardContent>
    </Card>
  );
}
