"use client";

import { useEffect, useState } from "react";
import { LoaderCircle, Package } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { getCalendarTaskProduct } from "@/actions/time-block-product";
import type { BlockProductRef } from "@/lib/time-block-product";
import type { CalendarProductOption } from "@/lib/time-block-types";
import { errorMessage } from "./calendar-constants";
import type { LinkedTask } from "./task-picker";
import { useTranslations } from "next-intl";

// Ô "Sản phẩm" của form sự kiện (owner 2026-10-28 — tab "Theo sản phẩm" hiện cả sự kiện của sản phẩm). 1 nguồn sự thật
// (src/lib/time-block-product.ts): sự kiện GẮN VIỆC → sản phẩm theo việc (chỉ hiện, không chọn được — đổi ở việc);
// sự kiện TỰ DO → chọn sản phẩm (bỏ trống = không thuộc sản phẩm nào).

const NONE = "";

interface EventProductFieldProps {
  inputId: string;
  products: readonly CalendarProductOption[];
  /** Việc đang gắn (null = sự kiện tự do). */
  task: LinkedTask | null;
  /** Sản phẩm đã chọn của sự kiện tự do. */
  value: string | null;
  onChange: (productId: string | null) => void;
  /** Sản phẩm đã biết của việc đang gắn lúc mở form (sửa khối) — khỏi tải lại. */
  initialTaskProduct?: { taskId: string; product: BlockProductRef | null } | null;
}

type TaskProductState =
  | { taskId: string; status: "loading" }
  | { taskId: string; status: "ready"; product: BlockProductRef | null }
  | { taskId: string; status: "error"; message: string };

/** Khoá việc "item:<id>" · "subtask:<id>" (khớp initialTaskProduct.taskId). */
export const linkedTaskKey = (task: Pick<LinkedTask, "kind" | "id">) => `${task.kind}:${task.id}`;

function useTaskProduct(task: LinkedTask | null, initial: EventProductFieldProps["initialTaskProduct"]): TaskProductState | null {
  const t = useTranslations("components.spaces.calendar.eventProductField");
  const key = task ? linkedTaskKey(task) : null;
  // Kết quả theo việc (đổi qua lại giữa các việc không tải lại); chỉ ghi trong callback của lần tải.
  const [loaded, setLoaded] = useState<ReadonlyMap<string, TaskProductState>>(() =>
    initial ? new Map([[initial.taskId, { taskId: initial.taskId, status: "ready", product: initial.product }]]) : new Map(),
  );
  const current = key ? loaded.get(key) : undefined;
  useEffect(() => {
    if (!task || !key || current) return;
    let cancelled = false;
    const save = (state: TaskProductState) => {
      if (!cancelled) setLoaded((prev) => new Map(prev).set(key, state));
    };
    getCalendarTaskProduct({ kind: task.kind, id: task.id })
      .then((product) => save({ taskId: key, status: "ready", product }))
      .catch((err: unknown) => save({ taskId: key, status: "error", message: errorMessage(err, t("khongTaiDuocSanPham")) }));
    return () => {
      cancelled = true;
    };
  }, [task, key, current, t]);
  if (!key) return null;
  return current ?? { taskId: key, status: "loading" };
}

export function EventProductField({ inputId, products, task, value, onChange, initialTaskProduct }: EventProductFieldProps) {
  const t = useTranslations("components.spaces.calendar.eventProductField");
  const derived = useTaskProduct(task, initialTaskProduct);

  if (task) {
    return (
      <div
        id={inputId}
        data-event-product="derived"
        className="flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-[13px] text-slate-700"
      >
        {derived?.status === "loading" ? (
          <LoaderCircle size={14} aria-hidden className="shrink-0 animate-spin text-slate-400" />
        ) : (
          <Package size={14} aria-hidden className="shrink-0 text-slate-400" />
        )}
        {derived?.status === "ready" ? (
          derived.product ? (
            <span className="truncate font-medium">{derived.product.name}</span>
          ) : (
            <span className="truncate text-slate-500">{t("congViecChuaGanSan")}</span>
          )
        ) : derived?.status === "error" ? (
          <span className="truncate text-red-600">{derived.message}</span>
        ) : (
          <span className="text-slate-500">{t("dangTai")}</span>
        )}
      </div>
    );
  }

  const options = [{ value: NONE, label: t("khongGanSanPham") }, ...products.map((p) => ({ value: p.id, label: p.name }))];
  // Sản phẩm đã gắn nhưng không còn trong danh sách (vừa bị xoá) → vẫn hiện để không đổi ngầm.
  const known = value === null || products.some((p) => p.id === value);
  return (
    <CustomSelect
      id={inputId}
      value={value ?? NONE}
      onChange={(next) => onChange(next === NONE ? null : next)}
      options={known ? options : [...options, { value: value ?? NONE, label: t("sanPhamKhongConTon") }]}
      placeholder={t("khongGanSanPham")}
    />
  );
}
