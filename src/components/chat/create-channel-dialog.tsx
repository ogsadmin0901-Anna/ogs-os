"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Hash, Lock } from "lucide-react";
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
import { createChannel } from "@/actions/chat";
import { toast } from "sonner";
import { actionErrorMessage } from "@/lib/action-error";
import { channelNoteError } from "@/lib/chat/chat-channel-model";
import { useChatT } from "@/components/chat/chat-locale";
import { ChannelNoteFields } from "@/components/chat/channel-note-fields";

// Tạo kênh ở 09 Chat = kênh Công ty (OGS-37) — như trước (Công khai / Riêng tư, tên, mô tả) + Mục đích và Quy tắc lưu.
// Kênh dự án tạo ở tab Chat của dự án.

interface CreateChannelDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CreateChannelDialog({ open, onOpenChange }: CreateChannelDialogProps) {
  const router = useRouter();
  const t = useChatT();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [purpose, setPurpose] = useState("");
  const [retentionNote, setRetentionNote] = useState("");
  const [type, setType] = useState<"PUBLIC" | "PRIVATE">("PUBLIC");
  const [loading, setLoading] = useState(false);

  const noteError = channelNoteError(purpose, retentionNote);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      toast.error(t("errors.nameRequired"));
      return;
    }
    if (noteError) {
      toast.error(t(`errors.${noteError}`));
      return;
    }

    setLoading(true);
    try {
      const channel = await createChannel({
        name: trimmedName,
        description: description.trim() || undefined,
        type,
        purpose: purpose.trim() || null,
        retentionNote: retentionNote.trim() || null,
      });
      toast.success(t("createCompany.created"));
      onOpenChange(false);
      setName("");
      setDescription("");
      setPurpose("");
      setRetentionNote("");
      setType("PUBLIC");
      router.push(`/chat/${channel.id}`);
    } catch (err) {
      toast.error(actionErrorMessage(err, t("createCompany.failed")));
    } finally {
      setLoading(false);
    }
  }

  const typeButton = (value: "PUBLIC" | "PRIVATE") =>
    `flex flex-1 items-center gap-2 rounded-lg border px-3 py-2.5 text-[13px] transition-all ${
      type === value
        ? "border-blue-300 bg-blue-50 text-blue-700 ring-2 ring-blue-100"
        : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
    }`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("createCompany.title")}</DialogTitle>
          <DialogDescription>{t("createCompany.description")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Phạm vi */}
          <div>
            <Label className="mb-2 text-[13px]">{t("createCompany.type")}</Label>
            <div className="mt-1.5 flex gap-2">
              <button type="button" onClick={() => setType("PUBLIC")} aria-pressed={type === "PUBLIC"} className={typeButton("PUBLIC")}>
                <Hash className="size-4" />
                <div className="text-left">
                  <p className="font-medium">{t("createCompany.public")}</p>
                  <p className="text-[11px] opacity-70">{t("createCompany.publicHint")}</p>
                </div>
              </button>
              <button type="button" onClick={() => setType("PRIVATE")} aria-pressed={type === "PRIVATE"} className={typeButton("PRIVATE")}>
                <Lock className="size-4" />
                <div className="text-left">
                  <p className="font-medium">{t("createCompany.private")}</p>
                  <p className="text-[11px] opacity-70">{t("createCompany.privateHint")}</p>
                </div>
              </button>
            </div>
          </div>

          <div>
            <Label htmlFor="channel-name" className="text-[13px]">{t("form.name")}</Label>
            <Input
              id="channel-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("form.namePlaceholder")}
              className="mt-1.5"
              autoFocus
            />
          </div>

          <div>
            <Label htmlFor="channel-desc" className="text-[13px]">
              {t("form.description")} <span className="font-normal text-slate-400">{t("form.optional")}</span>
            </Label>
            <Input
              id="channel-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("form.descriptionPlaceholder")}
              className="mt-1.5"
            />
          </div>

          <ChannelNoteFields
            purpose={purpose}
            retentionNote={retentionNote}
            onPurposeChange={setPurpose}
            onRetentionChange={setRetentionNote}
            disabled={loading}
          />
          {noteError && (
            <p role="alert" className="text-[12px] text-red-700">
              {t(`errors.${noteError}`)}
            </p>
          )}

          <DialogFooter>
            <Button type="submit" disabled={loading || !name.trim() || noteError !== null}>
              {loading ? t("createCompany.submitting") : t("createCompany.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
