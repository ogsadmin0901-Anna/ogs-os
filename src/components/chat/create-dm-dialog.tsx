"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { CustomSelect } from "@/components/custom-select";
import { OptionAvatar } from "@/components/ui/person-option";
import { createDM } from "@/actions/chat";
import { actionErrorMessage } from "@/lib/action-error";
import { personSearchKeywords } from "@/lib/chat/chat-list-model";
import { toast } from "sonner";

// Hộp "Tin nhắn mới" (nút Tạo mới ở cột trái 09 Chat — OGS-225): chọn 1 người → mở / tạo tin nhắn riêng. Nơi gọi truyền sẵn danh sách
// người thật (không bot, không chính mình — lib/chat/chat-list-model humanPeople). Ô tìm khớp tên tài khoản hoặc họ tên hồ sơ Nhân sự.

interface User {
  id: string;
  name: string | null;
  avatarUrl?: string | null;
  /** Họ tên hồ sơ Nhân sự (OGS-232) — ô tìm khớp cả tên này khi khác tên tài khoản. */
  profileName?: string | null;
}

interface CreateDmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  users: User[];
  currentUserId: string;
}

export function CreateDmDialog({ open, onOpenChange, users, currentUserId }: CreateDmDialogProps) {
  const t = useTranslations("components.chat.createDmDialog");
  const router = useRouter();
  const [selectedUserId, setSelectedUserId] = useState("");
  const [loading, setLoading] = useState(false);

  const userOptions = users
    .filter((u) => u.id !== currentUserId)
    .map((u) => ({
      value: u.id,
      label: u.name ?? "",
      keywords: personSearchKeywords({ name: u.name ?? "", profileName: u.profileName }),
      leading: <OptionAvatar name={u.name ?? ""} avatarUrl={u.avatarUrl} />,
    }));

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedUserId) return;
    setLoading(true);
    try {
      const channel = await createDM(selectedUserId);
      onOpenChange(false);
      setSelectedUserId("");
      router.push(`/chat/${channel.id}`);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("loi")));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("tieuDe")}</DialogTitle>
          <DialogDescription>{t("moTa")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-[13px] font-medium text-slate-700">{t("guiToi")}</label>
            <CustomSelect value={selectedUserId} onChange={setSelectedUserId} options={userOptions} placeholder={t("chonNguoi")} />
          </div>

          <DialogFooter>
            <Button type="submit" disabled={loading || !selectedUserId}>
              {loading ? t("dangMo") : t("batDau")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
