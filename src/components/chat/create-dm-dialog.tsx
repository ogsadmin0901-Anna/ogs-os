"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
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
import { toast } from "sonner";

interface User {
  id: string;
  name: string | null;
  avatarUrl?: string | null;
}

interface CreateDmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  users: User[];
  currentUserId: string;
}

export function CreateDmDialog({ open, onOpenChange, users, currentUserId }: CreateDmDialogProps) {
  const router = useRouter();
  const [selectedUserId, setSelectedUserId] = useState("");
  const [loading, setLoading] = useState(false);

  const otherUsers = users.filter((u) => u.id !== currentUserId);
  const userOptions = otherUsers.map((u) => ({
    value: u.id,
    label: u.name ?? "Unknown",
    leading: <OptionAvatar name={u.name ?? ""} avatarUrl={u.avatarUrl} />,
  }));

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedUserId) {
      toast.error("Please select a user");
      return;
    }

    setLoading(true);
    try {
      const channel = await createDM(selectedUserId);
      toast.success("Conversation started");
      onOpenChange(false);
      setSelectedUserId("");
      router.push(`/chat/${channel.id}`);
    } catch {
      toast.error("Failed to create conversation");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>New direct message</DialogTitle>
          <DialogDescription>
            Start a private conversation with someone on the team.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
              Send to
            </label>
            <CustomSelect
              value={selectedUserId}
              onChange={setSelectedUserId}
              options={userOptions}
              placeholder="Select a person..."
            />
          </div>

          <DialogFooter>
            <Button type="submit" disabled={loading || !selectedUserId}>
              {loading ? "Starting..." : "Start Conversation"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
