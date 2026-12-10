import type { ReactNode } from "react";
import { vnParts } from "@/lib/vn-time";
import { addDays, vnToday, vnYmd } from "@/lib/calendar-time";
import { splitMentions } from "@/components/chat/chat-mentions";
import { splitLinks } from "@/lib/linkify";
import { splitCodeSegments, splitIssueKeys } from "@/lib/chat/issue-key-model";
import { useChatIssueKeys } from "@/components/chat/chat-locale";
import { ChatIssueLink } from "@/components/chat/chat-issue-link";

// Định dạng dùng chung của khung chat (danh sách tin, thread, ô soạn tin).

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Times and day groups in Vietnam time (UTC+7), never the process / browser timezone: the server render (UTC in
// prod) and the browser must produce the same strings, or every chat page load is a hydration mismatch.
export function formatTime(date: Date): string {
  const p = vnParts(new Date(date));
  const hour12 = p.hour % 12 || 12;
  return `${hour12}:${String(p.minute).padStart(2, "0")} ${p.hour < 12 ? "AM" : "PM"}`;
}

export function formatDateLabel(date: Date): string {
  const ymd = vnYmd(new Date(date));
  const today = vnToday();
  if (ymd === today) return "Today";
  if (ymd === addDays(today, -1)) return "Yesterday";
  const [year, month, day] = ymd.split("-").map(Number);
  return `${MONTHS_SHORT[month - 1]} ${day}, ${year}`;
}

export function getDateKey(date: Date): string {
  return vnYmd(new Date(date));
}

/**
 * Nội dung tin → React: @tên, link web, mã việc (OGS-37 — "<MÃSPACE>-<số>" khi mã space có thật trong `issueKeys`, và TASK-####).
 * Mã việc không nhận trong URL (tách link trước) hay khối code `…` / ```…``` (đoạn code vẫn nhận @tên và link như trước).
 */
export function renderContent(content: string, issueKeys: ReadonlySet<string> = NO_KEYS): ReactNode {
  return splitCodeSegments(content).map((segment, s) => renderSegment(segment.text, !segment.code, issueKeys, `${s}`));
}

const NO_KEYS: ReadonlySet<string> = new Set();

function renderSegment(content: string, allowIssues: boolean, issueKeys: ReadonlySet<string>, keyPrefix: string): ReactNode {
  // @tên tô xanh, @all / @everyone / @channel (nhắc cả kênh) tô nổi hơn — chỉ đúng phần tên (chat-mentions.ts).
  return splitMentions(content).map((part, i) => {
    if (part.kind === "all") {
      return (
        <span key={`${keyPrefix}-${i}`} className="rounded bg-amber-100 px-1 font-semibold text-amber-800">
          {part.text}
        </span>
      );
    }
    if (part.kind === "mention") {
      return (
        <span key={`${keyPrefix}-${i}`} className="font-semibold text-blue-600">
          {part.text}
        </span>
      );
    }
    // URL trong tin → link mở tab mới (owner 2026-10-30: "không nhấn được để mở web như các phần mềm khác").
    return splitLinks(part.text).map((piece, j) => {
      if (piece.kind === "link") {
        return (
          <a
            key={`${keyPrefix}-${i}-${j}`}
            href={piece.href}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="break-all text-blue-600 underline decoration-blue-300 underline-offset-2 hover:decoration-blue-600"
          >
            {piece.text}
          </a>
        );
      }
      if (!allowIssues) return piece.text;
      return splitIssueKeys(piece.text, issueKeys).map((bit, k) =>
        bit.kind === "issue" ? <ChatIssueLink key={`${keyPrefix}-${i}-${j}-${k}`} code={bit.code} text={bit.text} /> : bit.text,
      );
    });
  });
}

/** Nội dung tin (bỏ qua khi rỗng — tin chỉ có tệp). Mã việc thành link theo danh sách mã space của 09 Chat (ChatIssueKeysProvider). */
export function MessageText({ content }: { content: string }) {
  const issueKeys = useChatIssueKeys();
  if (!content) return null;
  return <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-slate-700">{renderContent(content, issueKeys)}</p>;
}

export function getInitial(name: string | null): string {
  return (name ?? "?").charAt(0).toUpperCase();
}

export function getAvatarColor(name: string | null): string {
  const colors = [
    "bg-blue-500",
    "bg-emerald-500",
    "bg-violet-500",
    "bg-amber-500",
    "bg-rose-500",
    "bg-cyan-500",
    "bg-indigo-500",
    "bg-pink-500",
  ];
  const hash = (name ?? "").split("").reduce((acc, c) => acc + c.charCodeAt(0), 0);
  return colors[hash % colors.length];
}
