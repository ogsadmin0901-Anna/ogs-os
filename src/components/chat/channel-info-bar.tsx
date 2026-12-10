"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, Pencil, Plus, Target } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { updateChannelInfo } from "@/actions/chat";
import { actionErrorMessage } from "@/lib/action-error";
import { channelNoteError } from "@/lib/chat/chat-channel-model";
import { useChatT } from "@/components/chat/chat-locale";
import { ChannelNoteFields } from "@/components/chat/channel-note-fields";

// Dải dưới đầu kênh (OGS-37): Mục đích + Quy tắc lưu (nếu có). Người sửa được (kênh dự án: người sửa được dự án; kênh công ty: người
// tạo kênh / người quản lý Chat) có nút Sửa / Thêm. Quy tắc lưu chỉ là ghi chú — không xoá tin nào.

export function ChannelInfoBar({
  channelId,
  purpose,
  retentionNote,
  canEdit,
}: {
  channelId: string;
  purpose: string | null;
  retentionNote: string | null;
  canEdit: boolean;
}) {
  const t = useChatT();
  const [open, setOpen] = useState(false);
  if (!purpose && !retentionNote && !canEdit) return null;
  const empty = !purpose && !retentionNote;
  return (
    <>
      <div
        data-channel-info
        className="flex shrink-0 flex-wrap items-start gap-x-4 gap-y-1 border-b border-slate-100 bg-[#F7FAF8] px-4 py-1.5 text-[12px] text-slate-600 sm:px-5"
      >
        {purpose && (
          <p className="flex min-w-0 max-w-full items-start gap-1.5">
            <Target className="mt-0.5 size-3.5 shrink-0 text-[#377301]" aria-hidden />
            <span className="min-w-0 break-words">
              <span className="font-semibold text-slate-700">{t("header.purpose")}:</span> {purpose}
            </span>
          </p>
        )}
        {retentionNote && (
          <p className="flex min-w-0 max-w-full items-start gap-1.5">
            <Archive className="mt-0.5 size-3.5 shrink-0 text-slate-400" aria-hidden />
            <span className="min-w-0 break-words">
              <span className="font-semibold text-slate-700">{t("header.retention")}:</span> {retentionNote}
            </span>
          </p>
        )}
        {canEdit && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="ml-auto inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 transition-colors hover:bg-white hover:text-[#1E3A2B]"
          >
            {empty ? <Plus className="size-3" aria-hidden /> : <Pencil className="size-3" aria-hidden />}
            {empty ? t("header.addInfo") : t("header.editInfo")}
          </button>
        )}
      </div>
      {canEdit && (
        <ChannelInfoDialog
          open={open}
          onOpenChange={setOpen}
          channelId={channelId}
          purpose={purpose ?? ""}
          retentionNote={retentionNote ?? ""}
        />
      )}
    </>
  );
}

function ChannelInfoDialog({
  open,
  onOpenChange,
  channelId,
  purpose: initialPurpose,
  retentionNote: initialRetention,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channelId: string;
  purpose: string;
  retentionNote: string;
}) {
  const t = useChatT();
  const router = useRouter();
  const [purpose, setPurpose] = useState(initialPurpose);
  const [retentionNote, setRetentionNote] = useState(initialRetention);
  const [saving, setSaving] = useState(false);

  // Mỗi lần mở: điền lại giá trị hiện tại (có thể vừa được người khác sửa).
  useEffect(() => {
    if (open) {
      setPurpose(initialPurpose);
      setRetentionNote(initialRetention);
    }
  }, [open, initialPurpose, initialRetention]);

  const error = channelNoteError(purpose, retentionNote);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (error) return;
    setSaving(true);
    try {
      await updateChannelInfo({ channelId, purpose: purpose.trim() || null, retentionNote: retentionNote.trim() || null });
      toast.success(t("infoDialog.saved"));
      onOpenChange(false);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("infoDialog.failed")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("infoDialog.title")}</DialogTitle>
          <DialogDescription>{t("infoDialog.description")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <ChannelNoteFields
            purpose={purpose}
            retentionNote={retentionNote}
            onPurposeChange={setPurpose}
            onRetentionChange={setRetentionNote}
            disabled={saving}
          />
          {error && (
            <p role="alert" className="text-[12px] text-red-700">
              {t(`errors.${error}`)}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              {t("form.cancel")}
            </Button>
            <Button type="submit" disabled={saving || error !== null}>
              {saving ? t("form.saving") : t("form.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
