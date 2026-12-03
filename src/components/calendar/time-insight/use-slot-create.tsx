"use client";

import { useCallback, useState } from "react";
import { toast } from "sonner";
import { createTimeBlock } from "@/actions/time-blocks";
import { actionErrorMessage } from "@/lib/action-error";
import type { Ymd } from "@/lib/calendar-time";
import type { CalendarContext } from "@/lib/time-block-types";
import { BlockDialog, type CalendarDialogState } from "@/components/spaces/calendar/block-dialog";
import type { BlockFormValues } from "@/components/spaces/calendar/block-form";
import { blockFormFields } from "@/components/spaces/calendar/use-calendar-mutations";

// Tab "Phân bổ thời gian": bấm 1 khoảng trống → ĐÚNG form "Tạo sự kiện" của Lịch (BlockDialog), điền sẵn ngày + giờ của
// khoảng trống, lịch của người đang xem. Quyền tạo do server kiểm (createTimeBlock); UI chỉ mở khi người xem xếp lịch cho
// người đó được (context.viewable[].canManage). Lưu xong → tải lại tháng.

export interface SlotRange {
  day: Ymd;
  startMin: number;
  endMin: number;
}

interface UseSlotCreateOptions {
  context: CalendarContext;
  personId: string;
  onCreated: () => void;
}

const noop = () => {};

export function useSlotCreate({ context, personId, onCreated }: UseSlotCreateOptions) {
  const [dialog, setDialog] = useState<CalendarDialogState | null>(null);

  const open = useCallback(
    (slot: SlotRange) =>
      setDialog({
        kind: "form",
        blockId: null,
        initial: { title: "", notes: "", ...slot, ownerId: personId, color: null, attendees: [], task: null, productId: null },
      }),
    [personId],
  );

  const close = useCallback(() => setDialog(null), []);

  const submit = useCallback(
    async (values: BlockFormValues): Promise<boolean> => {
      try {
        const fields = blockFormFields(values);
        await createTimeBlock({ ...fields, ...(values.ownerId !== context.me.id ? { userId: values.ownerId } : {}) });
        toast.success("Đã thêm vào lịch");
        setDialog(null);
        onCreated();
        return true;
      } catch (err) {
        toast.error(actionErrorMessage(err, "Không lưu được sự kiện"));
        return false;
      }
    },
    [context.me.id, onCreated],
  );

  const element = dialog ? (
    <BlockDialog
      state={dialog}
      block={null}
      context={context}
      onClose={close}
      onEdit={noop}
      onDelete={async () => false}
      onSubmit={submit}
      onRangeChange={noop}
      onOpenTask={noop}
      onTaskTitle={noop}
      onTaskChanged={noop}
      onTaskProgress={noop}
      onShowBlock={noop}
    />
  ) : null;

  return { open, element };
}
