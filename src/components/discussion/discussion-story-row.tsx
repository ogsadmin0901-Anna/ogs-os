"use client";

import Link from "next/link";
import { CheckCircle2, Pencil } from "lucide-react";
import type { DiscussionPriority, DiscussionStoryInput, DiscussionStoryView } from "@/lib/discussion/types";
import { DiscussionStoryEditor } from "./discussion-story-editor";
import { useTranslations } from "next-intl";

interface DiscussionStoryRowProps {
  story: DiscussionStoryView;
  canDecide: boolean;
  selected: boolean;
  editing: boolean;
  saving: boolean;
  onToggle: (id: string) => void;
  onEdit: (id: string | null) => void;
  onSave: (story: DiscussionStoryView, value: DiscussionStoryInput) => void;
}

const PRIORITY_CLASS: Record<DiscussionPriority, string> = {
  HIGH: "bg-red-50 text-red-700 ring-red-200",
  MEDIUM: "bg-amber-50 text-amber-800 ring-amber-200",
  LOW: "bg-slate-50 text-slate-600 ring-slate-200",
};

function StoryStatus({ story }: { story: DiscussionStoryView }) {
  const t = useTranslations("components.discussion.discussionStoryRow");
  if (story.status === "ADDED") {
    return (
      <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[12px] text-emerald-700">
        <CheckCircle2 size={14} strokeWidth={2} aria-hidden />
        {t("daVaoDiscovery")}
        {story.discovery && (
          <Link href={story.discovery.href}
            className="rounded font-semibold text-blue-700 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
            {story.discovery.label}
          </Link>
        )}
        {story.decidedBy && <span className="text-slate-500">· {story.decidedBy}</span>}
      </p>
    );
  }
  if (story.status === "DROPPED") {
    return <p className="mt-2 text-[12px] text-slate-500">{t("daBo", { value: story.decidedBy ? ` · ${story.decidedBy}` : "" })}</p>;
  }
  return null;
}

/** 1 US trong hộp duyệt: ô chọn (chỉ mục chờ duyệt), số thứ tự, tiêu đề, ưu tiên, nội dung, tiêu chí; sửa tại chỗ. */
export function DiscussionStoryRow({ story, canDecide, selected, editing, saving, onToggle, onEdit, onSave }: DiscussionStoryRowProps) {
  const tlDiscussionPriority = useTranslations("common.discussionPriority");
  const t = useTranslations("components.discussion.discussionStoryRow");
  const pending = story.status === "PENDING";
  const selectable = canDecide && pending;
  const done = !pending;

  return (
    <li
      className={`flex gap-3 px-5 py-3 ${selected ? "bg-blue-50/50" : ""} ${done ? "opacity-80" : ""}`}>
      <div className="flex w-12 shrink-0 items-start gap-2 pt-0.5">
        {selectable ? (
          <input type="checkbox" checked={selected} onChange={() => onToggle(story.id)} aria-label={t("chonMuc", { position: story.position, title: story.title })}
            className="mt-0.5 h-4 w-4 cursor-pointer rounded border-slate-300 accent-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500" />
        ) : (
          <span className="h-4 w-4" aria-hidden />
        )}
        <span className="text-[13px] font-semibold tabular-nums text-slate-500" aria-label={t("muc", { position: story.position })}>{story.position}.</span>
      </div>

      <div className="min-w-0 flex-1">
        {editing ? (
          <DiscussionStoryEditor story={story} busy={saving} onSave={(value) => onSave(story, value)} onCancel={() => onEdit(null)} />
        ) : (
          <>
            <div className="flex items-start gap-2">
              <h3 className={`min-w-0 flex-1 text-[14px] font-semibold ${done ? "text-slate-600" : "text-slate-900"}`}>
                {story.title}
              </h3>
              <span className={`shrink-0 rounded-full px-2 py-px text-[11px] font-semibold ring-1 ring-inset ${PRIORITY_CLASS[story.priority]}`}>
                {t("uuTien", { value: tlDiscussionPriority(story.priority).toLowerCase() })}
              </span>
              {selectable && (
                <button type="button" onClick={() => onEdit(story.id)} aria-label={t("suaMuc", { position: story.position })} title={t("sua")}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
                  <Pencil size={13} strokeWidth={2} aria-hidden />
                </button>
              )}
            </div>
            <p className="mt-1 whitespace-pre-line text-[13px] text-slate-700">{story.story}</p>
            {story.acceptance.length > 0 && (
              <div className="mt-1.5">
                <p className="text-[12px] font-medium text-slate-500">{t("tieuChiChapNhan")}</p>
                <ul className="mt-0.5 list-disc space-y-0.5 pl-5 text-[13px] text-slate-700">
                  {story.acceptance.map((line, i) => <li key={i}>{line}</li>)}
                </ul>
              </div>
            )}
            <StoryStatus story={story} />
          </>
        )}
      </div>
    </li>
  );
}
