"use client";

// Báo mất mạng (OGS-74 / UX-05): thanh "Không có kết nối, thử lại" ở đầu vùng nội dung khi trình duyệt báo offline; có mạng lại →
// tự ẩn và tải lại dữ liệu trang. Lỗi mạng khi gửi form: form tự báo cùng câu (actionErrorMessage → NETWORK_ERROR_MESSAGE).

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, WifiOff } from "lucide-react";
import { useTranslations } from "next-intl";

function subscribe(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

export function NetworkStatus() {
  const t = useTranslations("components.os.networkStatus");
  const router = useRouter();
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  const [wasOffline, setWasOffline] = useState(false);

  useEffect(() => {
    if (!online) setWasOffline(true);
    else if (wasOffline) {
      setWasOffline(false);
      router.refresh();
    }
  }, [online, wasOffline, router]);

  if (online) return null;
  return (
    <div role="alert" className="no-print flex shrink-0 items-center gap-3 bg-amber-50 px-4 py-2 text-[14px] text-amber-900 md:px-6">
      <WifiOff size={16} className="shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{t("matKetNoi")}</span>
      <button type="button" onClick={() => router.refresh()} className="os-btn os-btn-secondary os-btn-sm shrink-0">
        <RefreshCw size={14} aria-hidden />
        {t("thuLai")}
      </button>
    </div>
  );
}
