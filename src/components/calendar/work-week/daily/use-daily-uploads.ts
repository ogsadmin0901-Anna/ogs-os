"use client";

import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { actionErrorMessage } from "@/lib/action-error";
import type { Ymd } from "@/lib/calendar-time";
import { uploadEntityFile } from "@/lib/upload-client";
import { DAILY_ATTACHMENT_MAX } from "@/lib/work-week/report-rules";
import type { DailyAttachment } from "@/lib/work-week/types";
import { takeWithinLimit } from "./daily-report-format";
import { useTranslations } from "next-intl";

// Tải file đính kèm báo cáo ngày lên ngay khi chọn / dán / kéo thả (POST /api/upload-daily, mỗi file 1 request song
// song). File đang tải hiện spinner riêng; xong → onUploaded (form nháp), lỗi → toast. Tối đa DAILY_ATTACHMENT_MAX tệp
// tính cả file đang tải.

export interface PendingUpload {
  id: string;
  name: string;
}

export function useDailyUploads(date: Ymd, attachedCount: number, onUploaded: (file: DailyAttachment) => void) {
  const tlLibText = useTranslations("common.libText");
  const t = useTranslations("components.calendar.workWeek.daily.useDailyUploads");
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const seq = useRef(0);

  const upload = useCallback(
    (files: readonly File[]) => {
      if (files.length === 0) return;
      const { accepted, skipped } = takeWithinLimit(files, attachedCount + pending.length, DAILY_ATTACHMENT_MAX);
      if (skipped > 0) toast.error(t("toiDaTepDinhKem", { DAILY_ATTACHMENT_MAX, skipped }));
      const items = accepted.map((file) => ({ file, item: { id: `up-${++seq.current}`, name: file.name || "file" } }));
      if (items.length === 0) return;
      setPending((p) => [...p, ...items.map((i) => i.item)]);
      for (const { file, item } of items) {
        uploadEntityFile("dailyReport", date, file)
          .then((data) => onUploaded({ url: data.fileUrl, name: data.fileName, size: data.fileSize, mimeType: data.mimeType }))
          .catch((err: unknown) => toast.error(`${item.name}: ${actionErrorMessage(err, tlLibText("UPLOAD_FAILED_MESSAGE"))}`))
          .finally(() => setPending((p) => p.filter((x) => x.id !== item.id)));
      }
    },
    [attachedCount, pending.length, t, date, onUploaded, tlLibText],
  );

  return { pending, upload, uploading: pending.length > 0 };
}
