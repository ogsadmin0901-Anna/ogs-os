"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ExternalLink, Link as LinkIcon } from "lucide-react";
import {
  addFeedbackComment,
  addFeedbackInsight,
  deleteFeedbackComment,
  deleteFeedbackInsight,
  updateFeedbackComment,
  updateFeedbackInsight,
  type FeedbackComment,
  type FeedbackInsight,
} from "@/actions/feedback";
import type { FeedbackPermissions } from "@/lib/feedback-space";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { PersonAvatar } from "./assignee-avatars";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

type Me = { id: string; isAdmin: boolean };
/** canComment = "comment.create" (viết); canModerate = "comment.delete" (xoá của người khác). Người viết luôn sửa / xoá được của mình. */
type ActivityPerms = Pick<FeedbackPermissions, "canComment" | "canModerate">;

function timeAgo(t: Translate, d: Date) {
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return t("vuaXong");
  if (s < 3600) return t("phutTruoc", { value: Math.floor(s / 60) });
  if (s < 86400) return t("gioTruoc", { value: Math.floor(s / 3600) });
  if (s < 7 * 86400) return t("ngayTruoc", { value: Math.floor(s / 86400) });
  return new Date(d).toLocaleDateString("vi-VN");
}

const inputCls =
  "block w-full resize-y rounded-lg border border-slate-300 px-3 py-2.5 text-[14px] leading-relaxed outline-none placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20";

function SaveCancel({ onSave, onCancel, saving, disabled, saveLabel: saveLabelProp }: { onSave: () => void; onCancel: () => void; saving: boolean; disabled?: boolean; saveLabel?: string }) {
  const t = useTranslations("components.feedback.feedbackActivity");
  const saveLabel = saveLabelProp ?? t("save");
  return (
    <div className="flex gap-2">
      <button
        type="button"
        onClick={onSave}
        disabled={saving || disabled}
        className="rounded-md bg-blue-600 px-3.5 py-1.5 text-[13px] font-semibold text-white hover:bg-blue-700 disabled:bg-slate-100 disabled:text-slate-400"
      >
        {saving ? t("dangLuu") : saveLabel}
      </button>
      <button type="button" onClick={onCancel} className="rounded-md px-3 py-1.5 text-[13px] text-slate-600 hover:bg-slate-100">
        {t("cancel")}
      </button>
    </div>
  );
}

/** Dòng "Edit · Delete" dưới mỗi mục (kiểu Jira). */
function ItemActions({ canEdit, canDelete, onEdit, onDelete }: { canEdit: boolean; canDelete: boolean; onEdit: () => void; onDelete: () => void }) {
  const t = useTranslations("components.feedback.feedbackActivity");
  if (!canEdit && !canDelete) return null;
  return (
    <div className="mt-1.5 flex items-center gap-1 text-[12px] font-medium text-slate-500">
      {canEdit && (
        <button type="button" onClick={onEdit} className="rounded px-1 hover:bg-slate-100 hover:text-slate-800">
          {t("edit")}
        </button>
      )}
      {canEdit && canDelete && <span className="text-slate-300">·</span>}
      {canDelete && (
        <button
          type="button"
          onClick={() => confirm(t("xoaMucNayKhongThe")) && onDelete()}
          className="rounded px-1 hover:bg-red-50 hover:text-red-600"
        >
          {t("delete")}
        </button>
      )}
    </div>
  );
}

function useAction(onChanged: () => void) {
  const t = useTranslations("components.feedback.feedbackActivity");
  const [isPending, start] = useTransition();
  const run = (fn: () => Promise<unknown>, after?: () => void) =>
    start(async () => {
      try {
        await fn();
        after?.();
        onChanged();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : t("thaoTacThatBai"));
      }
    });
  return { isPending, run };
}

// ── Comments ──────────────────────────────────────────────────────────────────

function CommentItem({ c, me, perms, onChanged }: { c: FeedbackComment; me: Me; perms: ActivityPerms; onChanged: () => void }) {
  const t = useTranslations("components.feedback.feedbackActivity");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(c.content);
  const { isPending, run } = useAction(onChanged);
  const mine = c.author.id === me.id;

  return (
    <li className="flex gap-3">
      <UserCardTrigger userId={c.author.id} name={c.author.name} className="shrink-0 self-start">
        <PersonAvatar id={c.author.id} name={c.author.name} avatarUrl={c.author.avatarUrl} size={30} />
      </UserCardTrigger>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-[13px]">
          <UserCardTrigger userId={c.author.id} name={c.author.name} className="rounded">
            <span className="font-semibold text-slate-800 hover:underline">{c.author.name}</span>
          </UserCardTrigger>
          <span className="text-slate-400">{timeAgo(t, c.createdAt)}</span>
        </div>
        {editing ? (
          <div className="mt-1.5 space-y-2">
            <textarea autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} className={inputCls} />
            <SaveCancel
              saving={isPending}
              disabled={!draft.trim()}
              onSave={() => run(() => updateFeedbackComment(c.id, draft), () => setEditing(false))}
              onCancel={() => {
                setDraft(c.content);
                setEditing(false);
              }}
            />
          </div>
        ) : (
          <>
            <p className="mt-1 whitespace-pre-wrap break-words text-[14px] leading-relaxed text-slate-700">{c.content}</p>
            <ItemActions
              canEdit={mine}
              canDelete={mine || perms.canModerate}
              onEdit={() => setEditing(true)}
              onDelete={() => run(() => deleteFeedbackComment(c.id))}
            />
          </>
        )}
      </div>
    </li>
  );
}

interface CommentsTabProps {
  feedbackId: string;
  comments: FeedbackComment[];
  me: Me;
  perms: ActivityPerms;
  onChanged: () => void;
}

export function CommentsTab({ feedbackId, comments, me, perms, onChanged }: CommentsTabProps) {
  const t = useTranslations("components.feedback.feedbackActivity");
  const [text, setText] = useState("");
  const { isPending, run } = useAction(onChanged);
  const submit = () => text.trim() && run(() => addFeedbackComment(feedbackId, text), () => setText(""));

  return (
    <div className="space-y-5">
      {perms.canComment && (
      <div className="space-y-2">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
          }}
          rows={3}
          placeholder={t("addACommentCtrlEnter")}
          className={inputCls}
        />
        {text.trim() && <SaveCancel saving={isPending} onSave={submit} onCancel={() => setText("")} />}
      </div>
      )}

      {comments.length === 0 ? (
        <p className="text-[13px] text-slate-400">{t("chuaCoBinhLuanNao")}</p>
      ) : (
        <ul className="space-y-5">
          {comments.map((c) => (
            <CommentItem key={c.id} c={c} me={me} perms={perms} onChanged={onChanged} />
          ))}
        </ul>
      )}
    </div>
  );
}

// ── Insights ──────────────────────────────────────────────────────────────────

function InsightForm({ initial, saveLabel, onSubmit, onCancel, saving }: {
  initial?: { content: string; link: string };
  saveLabel: string;
  onSubmit: (v: { content: string; link: string }) => void;
  onCancel?: () => void;
  saving: boolean;
}) {
  const t = useTranslations("components.feedback.feedbackActivity");
  const [content, setContent] = useState(initial?.content ?? "");
  const [link, setLink] = useState(initial?.link ?? "");
  const dirty = content.trim() !== "" || link.trim() !== "";
  return (
    <div className="space-y-3">
      <textarea
        autoFocus={!!initial}
        value={content}
        onChange={(e) => setContent(e.target.value)}
        rows={4}
        placeholder={t("addADescriptionBangChung")}
        className={inputCls}
      />
      <div className="relative">
        <LinkIcon size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder={t("pasteALink")}
          className="h-10 w-full rounded-lg border border-slate-300 pl-9 pr-3 text-[14px] outline-none placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
        />
      </div>
      {(dirty || initial) && (
        <SaveCancel
          saveLabel={saveLabel}
          saving={saving}
          disabled={!dirty}
          onSave={() => onSubmit({ content, link })}
          onCancel={() => {
            setContent(initial?.content ?? "");
            setLink(initial?.link ?? "");
            onCancel?.();
          }}
        />
      )}
    </div>
  );
}

function InsightItem({ ins, me, perms, onChanged }: { ins: FeedbackInsight; me: Me; perms: ActivityPerms; onChanged: () => void }) {
  const t = useTranslations("components.feedback.feedbackActivity");
  const [editing, setEditing] = useState(false);
  const { isPending, run } = useAction(onChanged);
  const mine = ins.author.id === me.id;

  return (
    <li className="rounded-lg border border-slate-200 p-3.5">
      <div className="flex items-center gap-2 text-[12px] text-slate-500">
        <UserCardTrigger userId={ins.author.id} name={ins.author.name} className="gap-2">
          <PersonAvatar id={ins.author.id} name={ins.author.name} avatarUrl={ins.author.avatarUrl} size={22} />
          <span className="font-medium text-slate-700 hover:underline">{ins.author.name}</span>
        </UserCardTrigger>
        <span>·</span>
        <span>{timeAgo(t, ins.createdAt)}</span>
      </div>
      {editing ? (
        <div className="mt-3">
          <InsightForm
            initial={{ content: ins.content, link: ins.link ?? "" }}
            saveLabel={t("save")}
            saving={isPending}
            onSubmit={(v) => run(() => updateFeedbackInsight(ins.id, v), () => setEditing(false))}
            onCancel={() => setEditing(false)}
          />
        </div>
      ) : (
        <>
          {ins.content && <p className="mt-2 whitespace-pre-wrap break-words text-[14px] leading-relaxed text-slate-800">{ins.content}</p>}
          {ins.link && (
            <a
              href={ins.link}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex max-w-full items-center gap-1.5 truncate text-[13px] text-blue-600 hover:underline"
            >
              <ExternalLink size={13} className="shrink-0" />
              <span className="truncate">{ins.link}</span>
            </a>
          )}
          <ItemActions
            canEdit={mine}
            canDelete={mine || perms.canModerate}
            onEdit={() => setEditing(true)}
            onDelete={() => run(() => deleteFeedbackInsight(ins.id))}
          />
        </>
      )}
    </li>
  );
}

interface InsightsTabProps {
  feedbackId: string;
  insights: FeedbackInsight[];
  me: Me;
  perms: ActivityPerms;
  onChanged: () => void;
}

export function InsightsTab({ feedbackId, insights, me, perms, onChanged }: InsightsTabProps) {
  const t = useTranslations("components.feedback.feedbackActivity");
  const { isPending, run } = useAction(onChanged);
  // Đổi key sau khi tạo để form trống lại.
  const [formKey, setFormKey] = useState(0);

  return (
    <div className="space-y-5">
      {perms.canComment && (
        <InsightForm
          key={formKey}
          saveLabel={t("create")}
          saving={isPending}
          onSubmit={(v) => run(() => addFeedbackInsight(feedbackId, v), () => setFormKey((k) => k + 1))}
        />
      )}
      {insights.length === 0 ? (
        <p className="text-[13px] text-slate-400">{t("chuaCoInsightNao")}</p>
      ) : (
        <ul className="space-y-3">
          {insights.map((ins) => (
            <InsightItem key={ins.id} ins={ins} me={me} perms={perms} onChanged={onChanged} />
          ))}
        </ul>
      )}
    </div>
  );
}
