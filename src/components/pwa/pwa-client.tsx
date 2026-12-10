"use client";

// PWA phía trình duyệt (OGS-74): đăng ký service worker (public/sw.js — chỉ bản production), giữ sự kiện "cài app" của Chrome /
// Edge Android, khung gợi ý cài app trên điện thoại và hộp hướng dẫn cài (iPhone: Chia sẻ → Thêm vào MH chính).

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Download, Share, SquarePlus, X } from "lucide-react";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { INSTALL_HINT_STORAGE_KEY, installHintKind, isIos, type InstallHint } from "@/lib/pwa/pwa-model";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

// ---------- Kho sự kiện "cài app" (bắt sớm ở layout gốc, dùng ở mọi chỗ) ----------

let deferred: BeforeInstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** Đặt ở layout gốc: đăng ký service worker + giữ sự kiện cài app. Không vẽ gì. */
export function PwaRegister() {
  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      deferred = e as BeforeInstallPromptEvent;
      emit();
    };
    const onInstalled = () => {
      deferred = null;
      installed = true;
      emit();
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    // Dev: không đăng ký (file JS của dev đổi liên tục — cache sẽ giữ bản cũ). Đã có SW từ bản cũ trên localhost thì vẫn chạy.
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((err: unknown) => console.warn("[pwa] không đăng ký được service worker", err));
    }
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);
  return null;
}

function readDismissed(): number | null {
  try {
    const raw = window.localStorage.getItem(INSTALL_HINT_STORAGE_KEY);
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

/** Trạng thái cài app của máy này. `kind` (gợi ý tự hiện) tôn trọng "Để sau"; `available` = vẫn mở được hộp hướng dẫn từ menu. */
export function useInstallApp() {
  const hasPrompt = useSyncExternalStore(subscribe, () => deferred !== null, () => false);
  const done = useSyncExternalStore(subscribe, () => installed, () => false);
  const [env, setEnv] = useState<{ standalone: boolean; ios: boolean; dismissedAt: number | null } | null>(null);

  useEffect(() => {
    // Đọc môi trường sau khi gắn vào trang (server không biết máy / localStorage).
    setEnv({ standalone: isStandalone(), ios: isIos(navigator.userAgent, navigator.maxTouchPoints), dismissedAt: readDismissed() });
  }, []);

  const kind: InstallHint =
    env && !done ? installHintKind({ standalone: env.standalone, ios: env.ios, hasPrompt, dismissedAt: env.dismissedAt, now: Date.now() }) : "none";
  const available: InstallHint =
    env && !done ? installHintKind({ standalone: env.standalone, ios: env.ios, hasPrompt, dismissedAt: null, now: Date.now() }) : "none";

  const dismiss = useCallback(() => {
    const now = Date.now();
    try {
      window.localStorage.setItem(INSTALL_HINT_STORAGE_KEY, String(now));
    } catch {
      // Chặn lưu → chỉ ẩn trong lần mở này.
    }
    setEnv((e) => (e ? { ...e, dismissedAt: now } : e));
  }, []);

  /** Android / máy tính: hiện hộp cài của trình duyệt. */
  const prompt = useCallback(async () => {
    const ev = deferred;
    if (!ev) return;
    await ev.prompt();
    await ev.userChoice.catch(() => null);
    deferred = null;
    emit();
  }, []);

  return { kind, available, dismiss, prompt };
}

// ---------- Giao diện ----------

/** Hộp hướng dẫn cài trên iPhone (Safari không có nút cài). */
export function InstallGuideDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations("components.pwa");
  const ref = useFocusTrap<HTMLDivElement>({ active: true });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-guide-title"
        className="w-full max-w-sm rounded-t-2xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl sm:pb-5"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="install-guide-title" className="text-[17px] font-bold text-[var(--os-ink)]">
            {t("caiAppLenManHinhChinh")}
          </h2>
          <button type="button" onClick={onClose} aria-label={t("dong")} className="os-icon-btn -mr-2 -mt-1">
            <X size={18} aria-hidden />
          </button>
        </div>
        <ol className="mt-4 space-y-3 text-[15px] text-slate-700">
          <li className="flex items-start gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--os-soft)] text-[var(--os-dark)]">
              <Share size={16} aria-hidden />
            </span>
            <span>
              {t.rich("buoc1", { b: (chunks) => <b>{chunks}</b> })}
            </span>
          </li>
          <li className="flex items-start gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--os-soft)] text-[var(--os-dark)]">
              <SquarePlus size={16} aria-hidden />
            </span>
            <span>
              {t.rich("buoc2", { b: (chunks) => <b>{chunks}</b> })}
            </span>
          </li>
        </ol>
        <p className="mt-4 text-[14px] text-slate-600">{t("moAppTuBieuTuong")}</p>
        <button type="button" onClick={onClose} className="os-btn os-btn-primary mt-5 w-full">
          {t("daHieu")}
        </button>
      </div>
    </div>,
    document.body,
  );
}

/** Nút / mục "Cài app" (menu Thêm): Android → hộp cài của trình duyệt; iPhone → hộp hướng dẫn. Đã cài / không hỗ trợ → ẩn. */
export function InstallAppMenuItem({ className }: { className?: string }) {
  const t = useTranslations("components.pwa");
  const { available, prompt } = useInstallApp();
  const [guide, setGuide] = useState(false);
  if (available === "none") return null;
  return (
    <>
      <button type="button" onClick={() => (available === "prompt" ? void prompt() : setGuide(true))} className={className}>
        <Download size={16} className="shrink-0" aria-hidden />
        {t("caiAppLenManHinhChinh")}
      </button>
      {guide && <InstallGuideDialog onClose={() => setGuide(false)} />}
    </>
  );
}

/** Khung gợi ý cài app ở đầu trang (chỉ điện thoại, ẩn 14 ngày khi bấm "Để sau"). */
export function InstallAppCard({ className }: { className?: string }) {
  const t = useTranslations("components.pwa");
  const { kind, dismiss, prompt } = useInstallApp();
  const [guide, setGuide] = useState(false);
  if (kind === "none") return null;
  return (
    <div role="region" aria-label={t("caiApp")} className={cn("mb-3 flex items-center gap-3 rounded-xl bg-white p-3 shadow-[0_1px_2px_rgba(16,40,24,0.06)] md:hidden", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- icon tĩnh nhỏ */}
      <img src="/pwa-192.png" alt="" width={40} height={40} className="h-10 w-10 shrink-0 rounded-lg" />
      <p className="min-w-0 flex-1 text-[14px] leading-snug text-slate-700">{t("caiAppDeMoNhanh")}</p>
      <div className="flex shrink-0 flex-col items-stretch gap-1">
        <button type="button" onClick={() => (kind === "prompt" ? void prompt() : setGuide(true))} className="os-btn os-btn-primary os-btn-sm">
          {kind === "prompt" ? t("caiApp") : t("cachCai")}
        </button>
        <button type="button" onClick={dismiss} className="os-btn os-btn-ghost os-btn-sm">
          {t("deSau")}
        </button>
      </div>
      {guide && <InstallGuideDialog onClose={() => setGuide(false)} />}
    </div>
  );
}
