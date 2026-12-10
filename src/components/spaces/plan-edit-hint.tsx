"use client";

import { useEffect, useState } from "react";
import { getPlanEditHint } from "@/actions/project-plan";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// 1 dòng nhỏ dưới tiêu đề panel việc: việc PO đề xuất đang chờ duyệt / cần sửa và người xem là người duyệt (PIC dự án / admin) → sửa
// hoặc giao việc = Duyệt (lib/projects/plan-edit-approve.ts). Server tự tính; lỗi / không xem được → không hiện gì.

const PENDING: readonly string[] = ["de-xuat", "can-sua"];
const HINT = (t: Translate) => (t("suaHoacGiaoViecNay"));

interface PlanEditHintProps {
  workItemId: string;
  /** plan_state của việc (có trong dữ liệu panel) — không chờ duyệt thì không hỏi server. */
  planState: string | null | undefined;
}

export function PlanEditHint({ workItemId, planState }: PlanEditHintProps) {
  const t = useTranslations("components.spaces.planEditHint");
  const pending = planState !== null && planState !== undefined && PENDING.includes(planState);
  const [show, setShow] = useState<{ id: string; on: boolean } | null>(null);

  useEffect(() => {
    if (!pending) return;
    let alive = true;
    getPlanEditHint(workItemId)
      .then((on) => {
        if (alive) setShow({ id: workItemId, on });
      })
      .catch(() => {
        // Chỉ là gợi ý — lỗi mạng / quyền thì không hiện.
      });
    return () => {
      alive = false;
    };
  }, [pending, workItemId]);

  if (!pending || show?.id !== workItemId || !show.on) return null;
  return <p className="text-[11px] text-amber-700">{HINT(t)}</p>;
}
