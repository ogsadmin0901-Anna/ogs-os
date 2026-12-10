"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { createTimeBlock, getCalendarContext, deleteTimeBlock, updateTimeBlock } from "@/actions/time-blocks";
import type { Ymd } from "@/lib/calendar-time";
import type { ProductWeekTask } from "@/lib/product-week/types";
import { createValuesForTask, manageablePeople } from "./product-week-model";
import { getTimeBlockForPopup } from "@/actions/time-block-product";
import { actionErrorMessage } from "@/lib/action-error";
import type { CalendarContext, CalendarTaskRef, TimeBlockItem } from "@/lib/time-block-types";
import { BlockDialog, type CalendarDialogState } from "@/components/spaces/calendar/block-dialog";
import { blockEditValues, type BlockFormValues } from "@/components/spaces/calendar/block-form";
import { blockFormFields } from "@/components/spaces/calendar/use-calendar-mutations";
import { useTranslations } from "next-intl";

// Tab "Theo sản phẩm": bấm chip giờ → ĐÚNG popup sự kiện của Lịch (BlockDialog: chi tiết · tiến độ · mô tả / bình luận ·
// sửa · xoá · mở chi tiết việc). Tab không tải sẵn đủ dữ liệu khối → tải 1 khối theo id (getTimeBlockForPopup — cùng luật
// xem của Lịch) + ngữ cảnh Lịch (người mời / sản phẩm cho form sửa, tải 1 lần). Có thay đổi → tải lại tuần khi đóng.

interface UseBlockPopupOptions {
  /** Đã sửa / xoá / đổi tiến độ trong popup → tải lại tuần của sản phẩm. */
  onChanged: () => void;
}

/** Mở popup cho 1 khối: trả `open(blockId)`, `pending` (đang tải) và phần tử popup để render. */
export function useBlockPopup({ onChanged }: UseBlockPopupOptions) {
  const t = useTranslations("components.calendar.productWeek.productWeekBlockPopup");
  const [dialog, setDialog] = useState<CalendarDialogState | null>(null);
  const [block, setBlock] = useState<TimeBlockItem | null>(null);
  const [context, setContext] = useState<CalendarContext | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const dirty = useRef(false);
  const seq = useRef(0);
  const contextRef = useRef<Promise<CalendarContext> | null>(null);

  const loadContext = useCallback(() => {
    contextRef.current ??= getCalendarContext().catch((err: unknown) => {
      contextRef.current = null;
      throw err;
    });
    return contextRef.current;
  }, []);

  const open = useCallback(
    async (blockId: string) => {
      const mySeq = ++seq.current;
      setPending(blockId);
      try {
        const [item, ctx] = await Promise.all([getTimeBlockForPopup(blockId), loadContext()]);
        if (mySeq !== seq.current) return;
        setContext(ctx);
        setBlock(item);
        setDialog({ kind: "details", blockId: item.id });
      } catch (err) {
        if (mySeq === seq.current) toast.error(actionErrorMessage(err, t("khongMoDuocSuKien")));
      } finally {
        if (mySeq === seq.current) setPending(null);
      }
    },
    [loadContext, t],
  );

  // Tải ngữ cảnh Lịch ngay khi vào tab để biết có hiện nút "+" tạo khối không (xếp lịch được cho ai đó).
  const [canCreate, setCanCreate] = useState(false);
  useEffect(() => {
    let alive = true;
    loadContext()
      .then((ctx) => {
        if (alive) setCanCreate(manageablePeople(ctx.viewable).length > 0);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [loadContext]);

  /** Bấm ô ngày của dòng việc → form "Tạo sự kiện" điền sẵn việc / ngày / giờ / lịch của ai. */
  const openCreate = useCallback(
    async (task: ProductWeekTask, day: Ymd) => {
      const mySeq = ++seq.current;
      try {
        const ctx = await loadContext();
        if (mySeq !== seq.current) return;
        if (manageablePeople(ctx.viewable).length === 0) return;
        setContext(ctx);
        setBlock(null);
        setDialog({ kind: "form", blockId: null, initial: createValuesForTask(task, day, ctx) });
      } catch {
        if (mySeq === seq.current) toast.error(t("khongMoDuocFormTao"));
      }
    },
    [loadContext, t],
  );

  const close = useCallback(() => {
    setDialog(null);
    if (dirty.current) {
      dirty.current = false;
      onChanged();
    }
  }, [onChanged]);

  const markDirty = useCallback(() => {
    dirty.current = true;
  }, []);

  const submit = useCallback(
    async (values: BlockFormValues, blockId: string | null): Promise<boolean> => {
      if (!blockId) {
        try {
          const fields = blockFormFields(values);
          await createTimeBlock({ ...fields, ...(context && values.ownerId !== context.me.id ? { userId: values.ownerId } : {}) });
          dirty.current = true;
          toast.success(t("daThemVaoLich"));
          close();
          return true;
        } catch (err) {
          toast.error(actionErrorMessage(err, t("khongLuuDuocSuKien")));
          return false;
        }
      }
      try {
        const saved = await updateTimeBlock(blockId, blockFormFields(values));
        setBlock(saved);
        dirty.current = true;
        setDialog({ kind: "details", blockId: saved.id });
        toast.success(t("daLuuSuKien"));
        return true;
      } catch (err) {
        toast.error(actionErrorMessage(err, t("khongLuuDuocSuKien")));
        return false;
      }
    },
    [context, t, close],
  );

  const remove = useCallback(
    async (target: TimeBlockItem): Promise<boolean> => {
      try {
        await deleteTimeBlock(target.id);
        dirty.current = true;
        toast.success(t("daXoaSuKien"));
        close();
        return true;
      } catch (err) {
        toast.error(actionErrorMessage(err, t("khongXoaDuocSuKien")));
        return false;
      }
    },
    [close, t],
  );

  // Đổi tuần / sản phẩm khi popup đang mở không xảy ra (popup modal) — nhưng huỷ lần tải dở khi unmount.
  useEffect(
    () => () => {
      seq.current += 1;
    },
    [],
  );

  const element =
    dialog && context ? (
      <BlockDialog
        state={dialog}
        block={block}
        context={context}
        ownerChoices={dialog.kind === "form" && dialog.blockId === null ? manageablePeople(context.viewable) : undefined}
        onClose={close}
        onEdit={(item) => setDialog({ kind: "form", blockId: item.id, initial: blockEditValues(item) })}
        onDelete={remove}
        onSubmit={submit}
        onRangeChange={() => {}}
        onOpenTask={(task: CalendarTaskRef, title: string, fromBlockId: string | null) =>
          setDialog({ kind: "task", blockId: fromBlockId, task, title })
        }
        onTaskTitle={(title) => setDialog((cur) => (cur?.kind === "task" && cur.title !== title ? { ...cur, title } : cur))}
        onTaskChanged={markDirty}
        onTaskProgress={markDirty}
        onShowBlock={(blockId) => setDialog({ kind: "details", blockId })}
      />
    ) : null;

  return { open, openCreate, canCreate, pending, element };
}
