"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Copy, Mail, MessageCircle, Pencil, Phone, ShieldCheck, X } from "lucide-react";
import { createDM } from "@/actions/chat";
import type { UserCard } from "@/actions/user-card";
import { UserAvatar } from "@/components/ui/user-avatar";
import { actionErrorMessage } from "@/lib/action-error";
import { loadUserCard, peekUserCard } from "@/components/users/user-card/user-card-cache";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";
import { formatDate } from "@/lib/locale-format";
import type { AppLocale } from "@/i18n/locale";
import { useAppLocale } from "@/components/i18n/use-format";

const CARD_WIDTH = 320;
const GAP = 8;
const EDGE = 8;
const COPIED_MS = 1500;

/** "Hoạt động 5 phút trước" — trạng thái dưới tên. */
function lastSeenLabel(t: Translate, card: UserCard, locale: AppLocale): string {
  if (card.locked) return t("taiKhoanDaKhoa");
  if (card.online) return t("dangHoatDong");
  if (!card.lastSeen) return t("chuaHoatDong");
  const min = Math.max(1, Math.floor((Date.now() - new Date(card.lastSeen).getTime()) / 60_000));
  if (min < 60) return t("hoatDongPhutTruoc", { min });
  const hours = Math.floor(min / 60);
  if (hours < 24) return t("hoatDongGioTruoc", { hours });
  const days = Math.floor(hours / 24);
  if (days < 30) return t("hoatDongNgayTruoc", { days });
  return t("hoatDongLanCuoi", { value: formatDate(card.lastSeen, locale) });
}

/** Đặt thẻ dưới phần tử được bấm (không đủ chỗ → phía trên), luôn nằm trong màn hình. Ghi thẳng style, không setState. */
function place(card: HTMLElement, anchor: HTMLElement) {
  const a = anchor.getBoundingClientRect();
  const h = card.offsetHeight;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(CARD_WIDTH, vw - EDGE * 2);
  const left = Math.min(Math.max(EDGE, a.left), vw - width - EDGE);
  const below = a.bottom + GAP;
  const top = below + h <= vh - EDGE || a.top - GAP - h < EDGE ? Math.min(below, Math.max(EDGE, vh - h - EDGE)) : a.top - GAP - h;
  card.style.width = `${width}px`;
  card.style.left = `${left}px`;
  card.style.top = `${top}px`;
  card.style.visibility = "visible";
}

export function UserCardPopover({ userId, anchor, onClose }: { userId: string; anchor: HTMLElement; onClose: () => void }) {
  const t = useTranslations("components.users.userCard.userCardPopover");
  const cardRef = useRef<HTMLDivElement>(null);
  const [card, setCard] = useState<UserCard | null>(() => peekUserCard(userId));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    loadUserCard(userId).then(
      (data) => { if (alive) setCard(data); },
      (err: unknown) => { if (alive) setError(actionErrorMessage(err, t("khongTaiDuocHoSo"))); },
    );
    return () => { alive = false; };
  }, [t, userId]);

  // Vị trí: lúc mở, khi nội dung đổi chiều cao (tải xong), khi cuộn / đổi cỡ cửa sổ.
  useLayoutEffect(() => {
    const el = cardRef.current;
    if (el) place(el, anchor);
  }, [anchor, card, error]);
  useEffect(() => {
    let frame = 0;
    const reposition = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { if (cardRef.current) place(cardRef.current, anchor); });
    };
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [anchor]);

  // Đóng: Esc (trả focus về chỗ bấm), bấm ra ngoài (trừ chính chỗ bấm — để bấm lại là toggle).
  const closeAndRefocus = useCallback(() => {
    onClose();
    anchor.focus({ preventScroll: true });
  }, [anchor, onClose]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeAndRefocus();
      }
    };
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (cardRef.current?.contains(target) || anchor.contains(target)) return;
      onClose();
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [anchor, closeAndRefocus, onClose]);

  useEffect(() => {
    cardRef.current?.focus({ preventScroll: true });
  }, []);

  const titleId = `user-card-${userId}`;
  return createPortal(
    <div
      ref={cardRef}
      role="dialog"
      aria-labelledby={card ? titleId : undefined}
      aria-label={card ? undefined : t("hoSoNguoiDung")}
      tabIndex={-1}
      data-user-card=""
      style={{ visibility: "hidden", top: 0, left: 0, width: CARD_WIDTH }}
      className="fixed z-[9998] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_16px_48px_-12px_rgba(15,23,42,0.28)] outline-none"
    >
      <button
        type="button"
        onClick={closeAndRefocus}
        aria-label={t("dong")}
        className="absolute right-2 top-2 z-10 rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
      {card ? (
        <CardBody card={card} titleId={titleId} onDone={onClose} />
      ) : error ? (
        <p role="alert" className="px-4 py-6 pr-10 text-[13px] text-red-600">{error}</p>
      ) : (
        <CardSkeleton />
      )}
    </div>,
    document.body,
  );
}

function CardSkeleton() {
  return (
    <div aria-busy="true" className="animate-pulse p-4">
      <div className="flex items-center gap-3">
        <div className="h-14 w-14 rounded-full bg-slate-100" />
        <div className="flex-1 space-y-2">
          <div className="h-3.5 w-36 rounded bg-slate-100" />
          <div className="h-3 w-24 rounded bg-slate-100" />
        </div>
      </div>
      <div className="mt-4 space-y-2.5">
        <div className="h-3 w-full rounded bg-slate-100" />
        <div className="h-3 w-4/5 rounded bg-slate-100" />
      </div>
    </div>
  );
}

function CardBody({ card, titleId, onDone }: { card: UserCard; titleId: string; onDone: () => void }) {
  const locale = useAppLocale();
  const t = useTranslations("components.users.userCard.userCardPopover");
  const router = useRouter();
  const [opening, setOpening] = useState(false);

  async function message() {
    setOpening(true);
    try {
      const channel = await createDM(card.id);
      onDone();
      router.push(`/chat/${channel.id}`);
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongMoDuocTinNhan")));
      setOpening(false);
    }
  }

  const statusDot = card.locked ? "bg-slate-300" : card.online ? "bg-emerald-500" : "bg-slate-300";
  return (
    <>
      <div className="flex items-center gap-3 px-4 pb-3 pt-4 pr-10">
        <UserAvatar
          name={card.name}
          avatarUrl={card.avatarUrl}
          className="h-14 w-14 rounded-full bg-gradient-to-br from-blue-500 to-blue-700 text-[18px] font-bold text-white"
        >
          <span aria-hidden className={`absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-white ${statusDot}`} />
        </UserAvatar>
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="truncate text-[15px] font-semibold text-slate-900" title={card.name}>{card.name}</h2>
          <p className={`truncate text-[13px] ${card.jobTitle ? "text-slate-700" : "text-slate-500 italic"}`}>
            {card.jobTitle ?? t("chuaCoChucDanh")}
          </p>
          <p className={`mt-0.5 text-[12px] ${card.online ? "font-medium text-emerald-700" : "text-slate-500"}`}>{lastSeenLabel(t, card, locale)}</p>
        </div>
      </div>

      <dl className="space-y-0.5 border-t border-slate-100 px-2 py-2">
        <InfoRow icon={<Phone className="h-4 w-4" aria-hidden />} label={t("dienThoai")} copyValue={card.phone}>
          {card.phone ? (
            <a href={`tel:${card.phone}`} className="text-blue-700 hover:underline">{card.phone}</a>
          ) : null}
        </InfoRow>
        <InfoRow icon={<Mail className="h-4 w-4" aria-hidden />} label={t("email")} copyValue={card.email}>
          {card.email ? (
            <a href={`mailto:${card.email}`} className="break-all text-blue-700 hover:underline">{card.email}</a>
          ) : null}
        </InfoRow>
        <InfoRow icon={<ShieldCheck className="h-4 w-4" aria-hidden />} label={t("vaiTro")}>
          {card.roles.length ? (
            <span className="flex flex-wrap gap-1">
              {card.roles.map((r) => (
                <span key={r} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">{r}</span>
              ))}
            </span>
          ) : null}
        </InfoRow>
      </dl>

      <div className="flex gap-2 border-t border-slate-100 px-3 py-2.5">
        {card.isSelf ? (
          <Link
            href="/profile"
            onClick={onDone}
            className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden /> {t("suaHoSoCuaToi")}
          </Link>
        ) : (
          <button
            type="button"
            onClick={message}
            disabled={opening || card.locked}
            className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-blue-600 text-[13px] font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <MessageCircle className="h-3.5 w-3.5" aria-hidden /> {opening ? t("dangMo") : t("nhanTin")}
          </button>
        )}
      </div>
    </>
  );
}

function InfoRow({ icon, label, copyValue, children }: { icon: ReactNode; label: string; copyValue?: string | null; children: ReactNode }) {
  const t = useTranslations("components.users.userCard.userCardPopover");
  const [copied, setCopied] = useState(false);
  async function copy() {
    if (!copyValue) return;
    try {
      await navigator.clipboard.writeText(copyValue);
      setCopied(true);
      setTimeout(() => setCopied(false), COPIED_MS);
    } catch {
      toast.error(t("khongSaoChepDuocHay"));
    }
  }
  return (
    <div className="group flex items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-slate-50">
      <span className="mt-0.5 shrink-0 text-slate-400">{icon}</span>
      <div className="min-w-0 flex-1">
        <dt className="text-[11px] font-medium text-slate-500">{label}</dt>
        <dd className="text-[13px] text-slate-800">{children ?? <span className="text-slate-500 italic">{t("chuaCapNhat")}</span>}</dd>
      </div>
      {copyValue && (
        <button
          type="button"
          onClick={copy}
          aria-label={copied ? t("daSaoChep", { value: label.toLowerCase() }) : t("saoChep", { value: label.toLowerCase() })}
          title={copied ? t("daSaoChep2") : t("saoChep2")}
          className="mt-1 shrink-0 rounded-md p-1 text-slate-400 transition hover:bg-white hover:text-slate-700 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 sm:opacity-0 sm:group-hover:opacity-100"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
        </button>
      )}
    </div>
  );
}
