"use client";

import { useEffect, useState } from "react";
import { getWorkItemDemoVideo, setWorkItemDemoVideo } from "@/actions/work-item-demo-video";
import { CustomSelect } from "@/components/custom-select";
import { FieldRow } from "@/components/panel/panel-kit";
import { DEMO_VIDEO_OPTIONS, demoVideoChoiceOf, parseDemoVideoChoice } from "@/lib/agent/demo-video-model";
import { toastActionError } from "@/lib/toast-helpers";
import { useTranslations } from "next-intl";

// Ô "Quay video demo" trong Details của panel việc (lib/agent/demo-video-model.ts): Không quay (mặc định) / Quay. Tự tải + lưu ngay;
// không sửa được việc → panel bọc <fieldset disabled>; server vẫn kiểm quyền.

interface WorkItemDemoVideoRowProps {
  workItemId: string;
}

export function WorkItemDemoVideoRow({ workItemId }: WorkItemDemoVideoRowProps) {
  const tlLibText = useTranslations("common.libText");
  const tlDemoVideo = useTranslations("common.demoVideo");
  const t = useTranslations("components.spaces.workItemDemoVideoRow");
  const [value, setValue] = useState<boolean | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let alive = true;
    getWorkItemDemoVideo(workItemId)
      .then(({ demoVideo }) => {
        if (alive) setValue(demoVideo);
      })
      // Ô phụ: không tải được (mất quyền xem / lỗi mạng) → ẩn, các ô khác của panel vẫn dùng bình thường.
      .catch(() => {
        if (alive) setValue(null);
      });
    return () => {
      alive = false;
    };
  }, [workItemId]);

  if (value === null) return null;

  async function choose(raw: string) {
    const next = parseDemoVideoChoice(raw);
    if (next === null || next === value) return;
    const before = value;
    setValue(next);
    setPending(true);
    try {
      setValue((await setWorkItemDemoVideo(workItemId, raw)).demoVideo);
    } catch (err) {
      setValue(before);
      toastActionError(err, t("khongLuuDuocLuaChon"));
    } finally {
      setPending(false);
    }
  }

  const choice = demoVideoChoiceOf(value);
  return (
    <FieldRow label={tlLibText("DEMO_VIDEO_LABEL")}>
      <CustomSelect
        size="sm"
        value={choice}
        onChange={(v) => void choose(v)}
        options={[...DEMO_VIDEO_OPTIONS.map((o) => ({ ...o, label: tlDemoVideo(o.value || "none") }))]}
        disabled={pending}
        aria-label={`${tlLibText("DEMO_VIDEO_LABEL")}: ${DEMO_VIDEO_OPTIONS.map((o) => ({ ...o, label: tlDemoVideo(o.value || "none") })).find((o) => o.value === choice)?.label ?? ""}`}
      />
    </FieldRow>
  );
}
