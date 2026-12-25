"use client";

// Dòng đích của việc (OGS-171): Không gian · Khách · Nhãn · Dự án · Dịch vụ — ở chi tiết việc; việc con hiện đích của việc cha (chỉ đọc,
// "Theo việc cha"). Chỉ đọc: Không gian không đổi được; khách / nhãn / dịch vụ đổi qua API PATCH /api/v1/tasks/:id.

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { getTaskTarget } from "@/actions/task-target";
import type { TaskTarget } from "@/lib/tasks/task-core-read";
import { displayAreaOf } from "@/lib/tasks/task-area-model";

export function TaskTargetLine({ workItemId, inherited = false }: { workItemId: string; inherited?: boolean }) {
  const t = useTranslations("components.spaces.taskTargetLine");
  const tlArea = useTranslations("common.workArea");
  const [target, setTarget] = useState<{ id: string; value: TaskTarget } | null>(null);

  useEffect(() => {
    let alive = true;
    getTaskTarget(workItemId)
      .then((value) => alive && setTarget({ id: workItemId, value }))
      .catch(() => alive && setTarget(null));
    return () => {
      alive = false;
    };
  }, [workItemId]);

  const v = target?.id === workItemId ? target.value : null;
  // OGS-243: việc cũ ghi OS mà nằm ở space People hiện là Nhân sự (chỉ đổi chữ).
  const area = displayAreaOf(v?.area, v?.space?.key);
  if (!v || !area) return null;
  const parts: { label: string; value: string }[] = [
    { label: t("khongGian"), value: tlArea(area) },
    ...(v.customer ? [{ label: t("khach"), value: v.customer.name }] : []),
    ...(v.brand ? [{ label: t("nhan"), value: v.brand.name }] : []),
    ...(v.project ? [{ label: t("duAn"), value: v.project.code ? `${v.project.code} · ${v.project.name}` : v.project.name }] : []),
    ...(v.service ? [{ label: t("dichVu"), value: v.service.name }] : []),
  ];
  return (
    // OGS-262: chữ phụ (Không gian, Khách…) cùng cỡ với mã cũ ở hàng chip — điện thoại 13px, máy tính 12px như cũ.
    <dl className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-slate-500 md:text-[12px]" data-task-target data-inherited={inherited || undefined}>
      {inherited && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">{t("theoViecCha")}</span>}
      {parts.map((p) => (
        <div key={p.label} className="inline-flex min-w-0 items-center gap-1">
          <dt>{p.label}:</dt>
          <dd className="truncate font-medium text-slate-700">{p.value}</dd>
        </div>
      ))}
    </dl>
  );
}
