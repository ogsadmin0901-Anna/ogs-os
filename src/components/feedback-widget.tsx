"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { createFeedback, type FeedbackType } from "@/actions/feedback";
import { Portal } from "@/components/feedback/portal";
import { CustomSelect } from "@/components/custom-select";
import { RichTextEditor } from "@/components/rich-text-editor";
import { actionErrorMessage } from "@/lib/action-error";
import { FEEDBACK_UPLOAD_TARGET, hasRichContent } from "@/lib/rich-media";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";
import { FAB_AVOID_ATTR, FAB_EDGE, feedbackFabRight } from "@/lib/app-shell/shell-ux-model";

export const OPEN_FEEDBACK_EVENT = "open-feedback-widget";

const TYPES = (tr: Translate): { value: FeedbackType; label: string; hint: string; active: string }[] => ([
  { value: "US", label: tr("userStory"), hint: tr("tinhNangCaiTienBan"), active: "border-blue-500 bg-blue-50 text-blue-700" },
  { value: "BUG", label: tr("bug"), hint: tr("phanMemBiLoiChay"), active: "border-red-500 bg-red-50 text-red-700" },
  { value: "IDEA", label: tr("idea"), hint: tr("yTuongGopYChung"), active: "border-amber-500 bg-amber-50 text-amber-700" },
]);

/** Nút góc màn hình không chọn loại (OGS-8) — server luôn lưu User Story. */
const CORNER_PLACEHOLDER = (tr: Translate) => (tr("moTaChiTietDan"));
const TITLE_REQUIRED = (tr: Translate) => (tr("nhapTieuDe"));

const PLACEHOLDER = (tr: Translate): Record<FeedbackType, string> => ({
  US: tr("moTaBanMuonLam"),
  BUG: tr("banDangLamGiThi"),
  IDEA: tr("chiaSeYTuongHoac"),
});

interface FeedbackFormPanelProps {
  open: boolean;
  onClose: () => void;
  /**
   * Có → thêm vào bảng Discovery của space này (nút Add trên tab, có chọn loại). Không → nút tròn góc màn hình: chỉ Tiêu đề + Mô tả,
   * vào Discovery của dự án nhận phản hồi (FEEDBACK_PROJECT_ID — OGS-8).
   */
  spaceId?: string;
  title?: string;
  successMessage?: string;
  /** Có → hiện ô Product (tuỳ chọn) khi loại = User Story. Space phát triển không truyền (chỉ 1 sản phẩm). */
  products?: { id: string; name: string }[];
  /** Có → feedback mới tự gắn dự án này (nút Add ở tab Discovery của trang dự án — EXC-1563). */
  projectId?: string;
  /** Khung mở từ nút góc màn hình: cách mép phải bằng nút (nút dời sang trái khi có panel ghim — OGS-96). */
  cornerRight?: number;
  /**
   * OGS-214: hiện thẳng trong trang (tab "Gửi góp ý" của /feedback) thay vì hộp nổi — cùng form, cùng luồng gửi như nút góc màn hình
   * (không spaceId → Discovery của dự án nhận phản hồi). Không có nền tối / nút đóng; Huỷ và gửi xong chỉ xoá nội dung đã nhập.
   */
  inline?: boolean;
}

/**
 * Khung nhập feedback (loại — chỉ nút Add, tiêu đề, mô tả có định dạng + dán ảnh). Mỗi nơi dùng một bản riêng, mỗi bản ghi vào space của
 * nó. Ảnh tải lên ngay khi dán / kéo thả (/api/upload-feedback); còn ảnh đang tải → khoá nút Gửi.
 */
export function FeedbackFormPanel({ open, onClose, spaceId, title: headingProp, successMessage: successMessageProp, products, projectId, cornerRight = FAB_EDGE, inline = false }: FeedbackFormPanelProps) {
  const tr = useTranslations("components.feedbackWidget");
  const heading = headingProp ?? tr("guiPhanHoi");
  // Nút góc màn hình / tab "Gửi góp ý" (không spaceId) → "Đã gửi tới Admin" (OGS-265: CEO/Admin nhận thông báo).
  const successMessage = successMessageProp ?? (spaceId ? tr("daGuiFeedbackCamOn") : tr("daGuiToiAdmin"));
  const [type, setType] = useState<FeedbackType>("US");
  const [title, setTitle] = useState("");
  const [titleError, setTitleError] = useState(false);
  const [description, setDescription] = useState("");
  const [productId, setProductId] = useState("");
  const [uploading, setUploading] = useState(false);
  const [isPending, startTransition] = useTransition();
  /** Nút Add trên bảng giữ chọn loại; nút góc màn hình bỏ (OGS-8). */
  const showTypes = !!spaceId;

  function handleClose() {
    onClose();
    setTitle("");
    setTitleError(false);
    setDescription("");
    setProductId("");
    setType("US");
    setUploading(false);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isPending || uploading) return;
    if (!title.trim()) {
      setTitleError(true);
      return;
    }
    startTransition(async () => {
      try {
        await createFeedback({
          title: title.trim(),
          description: hasRichContent(description) ? description : undefined,
          feedbackType: showTypes ? type : "US",
          spaceId,
          productId: showProduct ? productId || null : null,
          projectId: projectId ?? null,
        });
        toast.success(successMessage);
        handleClose();
      } catch (err) {
        // Giữ nguyên nội dung đã nhập để gửi lại.
        toast.error(actionErrorMessage(err, tr("guiThatBaiThuLai")));
      }
    });
  }

  const showProduct = !!products && showTypes && type === "US";

  if (!open) return null;
  const form = (
    <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
      {showTypes && (
        <div className="grid grid-cols-3 gap-2">
          {TYPES(tr).map((t) => (
            <button
              key={t.value}
              type="button"
              onClick={() => setType(t.value)}
              className={`rounded-lg border px-3 py-2 text-left transition-all ${
                type === t.value ? t.active : "border-slate-200 text-slate-600 hover:border-slate-300"
              }`}
            >
              <div className="text-[13px] font-semibold">{t.label}</div>
              <div className="mt-0.5 text-[11px] leading-snug opacity-75">{t.hint}</div>
            </button>
          ))}
        </div>
      )}

      <div>
        <input
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            if (e.target.value.trim()) setTitleError(false);
          }}
          placeholder={tr("tieuDe")}
          maxLength={200}
          autoFocus={!inline}
          aria-invalid={titleError}
          aria-describedby={titleError ? "feedback-title-error" : undefined}
          className={`w-full rounded-lg border px-3.5 py-2.5 text-[14px] placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
            titleError ? "border-red-400 focus:border-red-400 focus:ring-red-100" : "border-slate-200 focus:border-blue-400 focus:ring-blue-100"
          }`}
        />
        {titleError && (
          <p id="feedback-title-error" className="mt-1 text-[12px] text-red-600">
            {TITLE_REQUIRED(tr)}
          </p>
        )}
      </div>

      {showProduct && (
        <CustomSelect
          value={productId}
          onChange={setProductId}
          options={[{ value: "", label: tr("chuaChonProduct") }, ...products.map((p) => ({ value: p.id, label: p.name }))]}
          placeholder={tr("productTuyChon")}
          aria-label={tr("product")}
        />
      )}

      <RichTextEditor
        value={description}
        onChange={setDescription}
        placeholder={showTypes ? PLACEHOLDER(tr)[type] : CORNER_PLACEHOLDER(tr)}
        upload={FEEDBACK_UPLOAD_TARGET}
        onUploadingChange={setUploading}
      />

      <div className="flex gap-2">
        <button
          type="button"
          onClick={handleClose}
          className="flex-1 rounded-lg border border-slate-200 py-2.5 text-[14px] font-medium text-slate-600 transition-colors hover:bg-slate-50"
        >
          {tr("huy")}
        </button>
        <button
          type="submit"
          disabled={isPending || uploading}
          title={uploading ? tr("doiAnhTaiLenXong") : undefined}
          className="flex-1 rounded-lg bg-blue-600 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
        >
          {isPending ? tr("dangGui") : uploading ? tr("dangTaiAnh") : tr("gui")}
        </button>
      </div>
    </form>
  );
  if (inline) {
    return (
      <section className="flex w-full max-w-2xl flex-col rounded-xl border border-os-line bg-os-surface">
        <h2 className="border-b border-os-line px-5 py-4 text-[16px] font-semibold text-os-ink">{heading}</h2>
        {form}
      </section>
    );
  }
  // Portal: trong trang space, `fixed` bị neo theo khối có animation thay vì màn hình.
  return (
    <Portal>
      <div className="fixed inset-0 z-40 bg-black/20" onClick={handleClose} />
      {/* Mở từ nút Add trên bảng (có spaceId) → giữa màn hình, tránh nhầm với nút chat góc màn hình. */}
      <div
        className={`fixed z-50 flex w-[min(520px,calc(100vw-3rem))] flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl ${
          spaceId
            ? "left-1/2 top-1/2 max-h-[calc(100vh-3rem)] -translate-x-1/2 -translate-y-1/2"
            : "bottom-20 right-6 max-h-[calc(100vh-7rem)]"
        }`}
        style={spaceId || cornerRight === FAB_EDGE ? undefined : { right: cornerRight, maxWidth: `calc(100vw - ${cornerRight + FAB_EDGE}px)` }}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <span className="text-[16px] font-semibold text-slate-900">{heading}</span>
          <button
            onClick={handleClose}
            aria-label={tr("dong")}
            className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M1 1l12 12M13 1L1 13" /></svg>
          </button>
        </div>

        {form}
      </div>
    </Portal>
  );
}

/**
 * Khoảng cách mép phải của nút nổi (OGS-96): panel chi tiết ghim bên phải / ngăn sát mép phải đang mở (đánh dấu FAB_AVOID_ATTR) → dời
 * nút sang trái, ra ngoài mép ngăn (không ẩn nút). Theo dõi ngăn mở / đóng / kéo đổi rộng.
 */
function useFabRight(): number {
  const [right, setRight] = useState(FAB_EDGE);
  useEffect(() => {
    let watched: HTMLElement[] = [];
    // offsetWidth không tính transform → không lệch lúc ngăn đang trượt vào.
    const measure = () => setRight(feedbackFabRight(watched.map((el) => el.offsetWidth)));
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    const sync = () => {
      const now = Array.from(document.querySelectorAll<HTMLElement>(`[${FAB_AVOID_ATTR}]`));
      if (now.length !== watched.length || now.some((el, i) => el !== watched[i])) {
        watched.forEach((el) => resize?.unobserve(el));
        now.forEach((el) => resize?.observe(el));
        watched = now;
      }
      measure();
    };
    sync();
    const mutations = new MutationObserver(sync);
    mutations.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", measure);
    return () => {
      mutations.disconnect();
      resize?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  return right;
}

/**
 * Nút tròn Chat góc phải dưới (OGS-353 — thay nút mở hộp Gửi phản hồi): là đường dẫn tới /chat, mở trong tab đang dùng.
 * - Máy tính (≥ 768px): giữ chỗ / cỡ / màu cũ (48px, cách mép 24px), tự dời sang trái khi có ngăn ghim bên phải (OGS-96 — `right`).
 * - Điện thoại: cùng kiểu, đứng ngay trên nút tròn "+ Tạo nhanh" (OGS-74), cách 12px — chỗ đứng theo --os-chat-fab-offset (globals.css:
 *   tự hạ xuống góc khi không có nút Tạo nhanh, tự nhích lên khi trang có nút "Thêm tài liệu"). Ở /chat ẩn như nút Tạo nhanh (ô soạn
 *   tin sát đáy, nút sẽ đè tin mới nhất / nút Gửi).
 * Đang ở /chat mà bấm (máy tính) → không làm gì (không mất kênh đang mở).
 */
function ChatFab({ right }: { right: number }) {
  const tr = useTranslations("components.feedbackWidget");
  const onChat = /^\/chat(\/|$)/.test(usePathname() ?? "");
  return (
    <Link
      href="/chat"
      aria-label={tr("chat")}
      title={tr("chat")}
      data-chat-fab=""
      onClick={(e) => {
        if (onChat) e.preventDefault();
      }}
      style={right === FAB_EDGE ? undefined : ({ "--os-chat-fab-right": `${right}px` } as React.CSSProperties)}
      className={cn(
        "no-print fixed z-40 flex h-12 w-12 items-center justify-center rounded-full bg-blue-600 text-white shadow-lg transition-all hover:scale-105 hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 focus-visible:ring-offset-2 active:scale-95",
        // Điện thoại: tâm thẳng hàng nút Tạo nhanh 56px (right-4) → right-5.
        "right-5 bottom-[calc(var(--os-tabbar-h)+env(safe-area-inset-bottom)+var(--os-subbar-h,0px)+var(--os-chat-fab-offset,84px))]",
        "md:z-50 md:bottom-6 md:right-[var(--os-chat-fab-right,24px)]",
        onChat && "max-md:hidden",
      )}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" />
      </svg>
    </Link>
  );
}

/**
 * Nút Chat góc màn hình (OGS-353) + hộp Gửi phản hồi nổi. Hộp không còn mở từ nút góc — chỉ mở từ mục "Thêm" của menu điện thoại
 * (OPEN_FEEDBACK_EVENT); máy tính gửi góp ý ở menu tài khoản → "Trợ giúp và Gửi góp ý" (/feedback, tab "Gửi góp ý" — OGS-214).
 * Phản hồi luôn vào Discovery của dự án nhận phản hồi (FEEDBACK_PROJECT_ID — OGS-8), loại User Story.
 */
export function FeedbackWidget() {
  const [open, setOpen] = useState(false);
  const right = useFabRight();

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_FEEDBACK_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_FEEDBACK_EVENT, onOpen);
  }, []);

  return (
    <>
      <ChatFab right={right} />
      <FeedbackFormPanel open={open} onClose={() => setOpen(false)} cornerRight={right} />
    </>
  );
}
