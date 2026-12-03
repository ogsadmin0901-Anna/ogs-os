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

interface CreateChannelDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CreateChannelDialog({ open, onOpenChange }: CreateChannelDialogProps) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [type, setType] = useState<"PUBLIC" | "PRIVATE">("PUBLIC");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      toast.error("Channel name is required");
      return;
    }

    setLoading(true);
    try {
      const channel = await createChannel({
        name: trimmedName,
        description: description.trim() || undefined,
        type,
      });
      toast.success("Channel created");
      onOpenChange(false);
      setName("");
      setDescription("");
      setType("PUBLIC");
      router.push(`/chat/${channel.id}`);
    } catch {
      toast.error("Failed to create channel");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Create a channel</DialogTitle>
          <DialogDescription>
            Channels are where conversations happen. Create one for a topic, project, or team.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Channel Type Toggle */}
          <div>
            <Label className="mb-2 text-[13px]">Type</Label>
            <div className="mt-1.5 flex gap-2">
              <button
                type="button"
                onClick={() => setType("PUBLIC")}
                className={`flex flex-1 items-center gap-2 rounded-lg border px-3 py-2.5 text-[13px] transition-all ${
                  type === "PUBLIC"
                    ? "border-blue-300 bg-blue-50 text-blue-700 ring-2 ring-blue-100"
                    : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                }`}
              >
                <Hash className="size-4" />
                <div className="text-left">
                  <p className="font-medium">Public</p>
                  <p className="text-[11px] opacity-70">Anyone can join</p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setType("PRIVATE")}
                className={`flex flex-1 items-center gap-2 rounded-lg border px-3 py-2.5 text-[13px] transition-all ${
                  type === "PRIVATE"
                    ? "border-blue-300 bg-blue-50 text-blue-700 ring-2 ring-blue-100"
                    : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                }`}
              >
                <Lock className="size-4" />
                <div className="text-left">
                  <p className="font-medium">Private</p>
                  <p className="text-[11px] opacity-70">Invite only</p>
                </div>
              </button>
            </div>
          </div>

          {/* Name */}
          <div>
            <Label htmlFor="channel-name" className="text-[13px]">Name</Label>
            <Input
              id="channel-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. design-review"
              className="mt-1.5"
              autoFocus
            />
          </div>

          {/* Description */}
          <div>
            <Label htmlFor="channel-desc" className="text-[13px]">
              Description <span className="font-normal text-slate-400">(optional)</span>
            </Label>
            <Input
              id="channel-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What is this channel about?"
              className="mt-1.5"
            />
          </div>

          <DialogFooter>
            <Button type="submit" disabled={loading || !name.trim()}>
              {loading ? "Creating..." : "Create Channel"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
