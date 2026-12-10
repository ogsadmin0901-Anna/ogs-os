"use client";

import { useCallback } from "react";
import { toast } from "sonner";
import { createTimeBlock, deleteTimeBlock, updateTimeBlock } from "@/actions/time-blocks";
import { vnInstant, type Ymd } from "@/lib/calendar-time";
import type { CalendarTask, TimeBlockItem } from "@/lib/time-block-types";
import type { BlockFormValues } from "./block-form";
import { errorMessage } from "./calendar-constants";
import type { DraftRange, DraftStore } from "./draft-store";
import type { BlockRange } from "./grid-gestures";
import { linkFields, toLinkedTask } from "./task-picker";
import { useTranslations } from "next-intl";

// Ghi lịch (tạo / sửa / kéo / xoá / thả việc) + toast. Lỗi server đọc bằng actionErrorMessage (docs/ERRORS.md).

type BlocksUpdater = (blocks: TimeBlockItem[]) => TimeBlockItem[];

interface CalendarMutationsOptions {
  meId: string;
  /** Lịch đang xem — thả việc / tạo sự kiện vào lịch người này. */
  dropUserId: string;
  draftStore: DraftStore;
  updateBlocks: (update: BlocksUpdater) => void;
  upsertBlock: (item: TimeBlockItem, replaceOnly?: TimeBlockItem) => void;
  removeBlock: (id: string) => void;
  closeDialog: () => void;
  /** Khối vừa lưu nằm ngoài lịch đang xem → câu mô tả (toast), không thì undefined. */
  outOfViewNote: (block: TimeBlockItem) => string | undefined;
  /** Danh sách "Việc cần làm" cần tải lại ("Đã xếp" đổi). */
  onTasksChanged: () => void;
}

export function toIsoRange(range: { day: Ymd; startMin: number; endMin: number }): { startAt: string; endAt: string } {
  return {
    startAt: vnInstant(range.day, range.startMin).toISOString(),
    endAt: vnInstant(range.day, range.endMin).toISOString(),
  };
}

/** Form sự kiện → trường gửi createTimeBlock / updateTimeBlock (Lịch + popup ở tab "Theo sản phẩm" dùng chung). */
export function blockFormFields(values: BlockFormValues) {
  return {
    title: values.title.trim() || values.task?.title || "",
    notes: values.notes.trim() || null,
    color: values.color,
    attendeeIds: values.attendees.map((person) => person.id),
    ...toIsoRange(values),
    // Subtask → subtaskId (server gắn việc cha); work item → workItemId; gỡ → cả hai null.
    ...linkFields(values.task),
    // Sự kiện tự do: sản phẩm đã chọn; gắn việc → server bỏ qua (sản phẩm theo việc).
    productId: values.task ? null : values.productId,
    // Google Meet: bật = tạo / giữ + đồng bộ · tắt = bỏ (src/lib/google/time-block-sync.ts). Không rõ (form không
    // biết khối có Meet chưa) → không gửi, server giữ nguyên.
    ...(values.googleMeet !== undefined ? { googleMeet: values.googleMeet } : {}),
    // Ca live (OGS-64): chỉ khi gắn việc — gỡ việc thì gửi false (server cũng tự bỏ). Form không biết (dữ liệu cũ) → không gửi.
    ...(values.isLiveShift !== undefined ? { isLiveShift: values.task ? values.isLiveShift : false } : {}),
  };
}

export function useCalendarMutations({
  meId,
  dropUserId,
  draftStore,
  updateBlocks,
  upsertBlock,
  removeBlock,
  closeDialog,
  outOfViewNote,
  onTasksChanged,
}: CalendarMutationsOptions) {
  const t = useTranslations("components.spaces.calendar.useCalendarMutations");
  const saveForm = useCallback(
    async (values: BlockFormValues, blockId: string | null): Promise<boolean> => {
      const fields = blockFormFields(values);
      try {
        const saved = blockId
          ? await updateTimeBlock(blockId, fields)
          : await createTimeBlock({ ...fields, ...(values.ownerId !== meId ? { userId: values.ownerId } : {}) });
        upsertBlock(saved);
        onTasksChanged();
        closeDialog();
        toast.success(blockId ? t("daLuuSuKien") : t("daThemVaoLich"), { description: outOfViewNote(saved) });
        return true;
      } catch (err) {
        toast.error(errorMessage(err, t("khongLuuDuocSuKien")));
        return false;
      }
    },
    [meId, upsertBlock, onTasksChanged, closeDialog, t, outOfViewNote],
  );

  const moveBlock = useCallback(
    async (block: TimeBlockItem, next: BlockRange) => {
      const range = toIsoRange(next);
      const optimistic: TimeBlockItem = { ...block, ...range };
      updateBlocks((blocks) => blocks.map((b) => (b.id === block.id ? optimistic : b)));
      try {
        const saved = await updateTimeBlock(block.id, range);
        upsertBlock(saved, optimistic);
        onTasksChanged();
      } catch (err) {
        updateBlocks((blocks) => blocks.map((b) => (b === optimistic ? block : b)));
        toast.error(errorMessage(err, t("khongDoiDuocGioCua")));
      }
    },
    [updateBlocks, upsertBlock, onTasksChanged, t],
  );

  const deleteBlock = useCallback(
    async (block: TimeBlockItem): Promise<boolean> => {
      try {
        await deleteTimeBlock(block.id);
        removeBlock(block.id);
        onTasksChanged();
        closeDialog();
        toast.success(t("daXoaKhoiThoiGian"));
        return true;
      } catch (err) {
        toast.error(errorMessage(err, t("khongXoaDuocKhoiThoi")));
        return false;
      }
    },
    [removeBlock, onTasksChanged, closeDialog, t],
  );

  const dropTask = useCallback(
    async (task: CalendarTask, range: DraftRange) => {
      try {
        // Không gửi tiêu đề → server lấy tên subtask / công việc (đã cắt đúng giới hạn 200 ký tự).
        const saved = await createTimeBlock({
          ...toIsoRange(range),
          ...linkFields(toLinkedTask(task)),
          ...(dropUserId !== meId ? { userId: dropUserId } : {}),
        });
        upsertBlock(saved);
        toast.success(t("daXepLich", { value: task.key ?? task.title }), { description: outOfViewNote(saved) });
        onTasksChanged();
      } catch (err) {
        toast.error(errorMessage(err, t("khongXepLichDuocCong")));
      } finally {
        draftStore.set(null);
      }
    },
    [dropUserId, meId, upsertBlock, t, outOfViewNote, onTasksChanged, draftStore],
  );

  return { saveForm, moveBlock, deleteBlock, dropTask };
}
