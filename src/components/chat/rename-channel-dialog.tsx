"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { renameChannel } from "@/actions/chat";
import { actionErrorMessage } from "@/lib/action-error";
import { CHANNEL_NAME_MAX, channelNameError } from "@/lib/chat-channel-rename-model";
import { useTranslations } from "next-intl";

interface RenameChannelDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channelId: string;
  channelName: string;
}

/** Hộp đổi tên kênh (EXC-1560) — chỉ ô Tên, điền sẵn tên hiện tại. Lưu lỗi: hộp vẫn mở, tên cũ giữ nguyên. */
export function RenameChannelDialog({ open, onOpenChange, channelId, channelName }: RenameChannelDialogProps) {
  const t = useTranslations("components.chat.renameChannelDialog");
  const router = useRouter();
  const [name, setName] = useState(channelName);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);

  // Mỗi lần mở: điền lại tên hiện tại (có thể vừa được người khác đổi).
  useEffect(() => {
    if (open) {
      setName(channelName);
      setTouched(false);
    }
  }, [open, channelName]);

  const error = channelNameError(name);
  const unchanged = name.trim() === channelName.trim();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (error) return;
    if (unchanged) {
      onOpenChange(false);
      return;
    }
    setSaving(true);
    try {
      await renameChannel(channelId, name);
      toast.success(t("daDoiTenKenh"));
      onOpenChange(false);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongDoiDuocTenKenh")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!saving) onOpenChange(next); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("doiTenKenh")}</DialogTitle>
          <DialogDescription>{t("tenMoiHienVoiMoi")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <Label htmlFor="rename-channel-name" className="text-[13px]">{t("tenKenh")}</Label>
            <Input
              id="rename-channel-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setTouched(true);
              }}
              aria-invalid={touched && error ? true : undefined}
              aria-describedby="rename-channel-hint"
              className="mt-1.5"
              autoFocus
              disabled={saving}
            />
            <p
              id="rename-channel-hint"
              className={`mt-1 flex justify-between gap-2 text-[11px] ${touched && error ? "text-red-600" : "text-slate-400"}`}
            >
              <span>{touched && error ? error : t("batBuocNhap")}</span>
              <span className="tabular-nums">{name.trim().length}/{CHANNEL_NAME_MAX}</span>
            </p>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              {t("huy")}
            </Button>
            <Button type="submit" disabled={saving || Boolean(error)}>
              {saving ? t("dangLuu") : t("luu")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
