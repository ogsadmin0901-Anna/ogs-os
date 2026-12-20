import { useTranslations } from "next-intl";
// /chat chưa chọn kênh: desktop hiện lời nhắc cạnh danh sách kênh; mobile chỉ hiện danh sách kênh (chat-channel-nav).
export default function ChatPage() {
  const t = useTranslations("app.dashboard.chat.page");
  return (
    <div className="hidden flex-1 items-center justify-center md:flex">
      <div className="text-center">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-os-soft">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" />
          </svg>
        </div>
        <h2 className="text-[16px] font-semibold text-slate-800">{t("chonMotKenh")}</h2>
        <p className="mt-1 text-[13px] text-slate-500">{t("chonKenhHoacNguoiO")}</p>
      </div>
    </div>
  );
}
