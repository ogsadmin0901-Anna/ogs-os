import type { ReactNode } from "react";
import { formatDate, formatTime as formatClock } from "@/lib/locale-format";
import type { AppLocale } from "@/i18n/locale";
import { addDays, vnToday, vnYmd } from "@/lib/calendar-time";
import { splitMentions } from "@/components/chat/chat-mentions";
import { splitLinks } from "@/lib/linkify";
import { splitCodeSegments, splitIssueKeys } from "@/lib/chat/issue-key-model";
import { useChatIssueKeys } from "@/components/chat/chat-locale";
import { ChatIssueLink } from "@/components/chat/chat-issue-link";

// Định dạng dùng chung của khung chat (danh sách tin, thread, ô soạn tin).

// Times and day groups in Vietnam time (UTC+7), never the process / browser timezone: the server render (UTC in
// prod) and the browser must produce the same strings, or every chat page load is a hydration mismatch.
/** Giờ của tin: 24h ở cả VI / EN ("14:05") — theo bộ định dạng chung (OGS-130). */
export function formatTime(date: Date): string {
  return formatClock(new Date(date));
}

/** Vạch ngày giữa các tin: "Hôm nay" / "Hôm qua" (theo bộ chữ), còn lại ngày theo ngôn ngữ (VI 09/12/2026 · EN Dec 9, 2026). */
export function formatDateLabel(date: Date, locale: AppLocale, labels: { today: string; yesterday: string }): string {
  const ymd = vnYmd(new Date(date));
  const today = vnToday();
  if (ymd === today) return labels.today;
  if (ymd === addDays(today, -1)) return labels.yesterday;
  return formatDate(ymd, locale);
}

export function getDateKey(date: Date): string {
  return vnYmd(new Date(date));
}

/**
 * Nội dung tin → React: @tên, link web, mã việc (OGS-37 — "<MÃSPACE>-<số>" khi mã space có thật trong `issueKeys`, và TASK-####).
 * Mã việc không nhận trong URL (tách link trước) hay khối code `…` / ```…``` (đoạn code vẫn nhận @tên và link như trước).
 */
export function renderContent(content: string, issueKeys: ReadonlySet<string> = NO_KEYS, tone: TextTone = "default"): ReactNode {
  return splitCodeSegments(content).map((segment, s) => renderSegment(segment.text, !segment.code, issueKeys, `${s}`, tone));
}

/**
 * Nền chữ của tin: "default" = nền trắng / xám nhạt (kênh, thread, bong bóng người kia); "onPrimary" = bong bóng của mình trong chat riêng
 * (nền màu chính, OGS-225) — @tên / link lấy màu chữ của bong bóng (vẫn đậm / gạch chân), vì chữ xanh màu chính sẽ chìm vào nền.
 */
export type TextTone = "default" | "onPrimary";

const NO_KEYS: ReadonlySet<string> = new Set();

function renderSegment(
  content: string,
  allowIssues: boolean,
  issueKeys: ReadonlySet<string>,
  keyPrefix: string,
  tone: TextTone,
): ReactNode {
  const onPrimary = tone === "onPrimary";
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
        <span
          key={`${keyPrefix}-${i}`}
          className={onPrimary ? "font-semibold underline decoration-current/50 underline-offset-2" : "font-semibold text-blue-600"}
        >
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
            className={
              onPrimary
                ? "break-all underline decoration-current/60 underline-offset-2 hover:decoration-current"
                : "break-all text-blue-600 underline decoration-blue-300 underline-offset-2 hover:decoration-blue-600"
            }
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
export function MessageText({ content, tone = "default", className }: { content: string; tone?: TextTone; className?: string }) {
  const issueKeys = useChatIssueKeys();
  if (!content) return null;
  return (
    <p className={className ?? "whitespace-pre-wrap text-[13px] leading-relaxed text-slate-700"}>
      {renderContent(content, issueKeys, tone)}
    </p>
  );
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
