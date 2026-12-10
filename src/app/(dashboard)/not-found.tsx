import Link from "next/link";
import { useTranslations } from "next-intl";

export default function DashboardNotFound() {
  const t = useTranslations("app.dashboard.notFound");
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-slate-100">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
        </svg>
      </div>
      <p className="text-[13px] font-semibold uppercase tracking-wide text-slate-400">404</p>
      <h1 className="mt-1 text-xl font-bold tracking-tight text-slate-900">{t("khongTimThayTrang")}</h1>
      <p className="mt-2 max-w-md text-[14px] text-slate-500">
        {t("trangBanTimKhongTon")}
      </p>
      <Link
        href="/"
        className="mt-6 inline-flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-5 text-[13px] font-medium text-white shadow-sm transition-colors hover:bg-blue-700"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          <path d="M9 22V12h6v10" />
        </svg>
        {t("veTrangChu")}
      </Link>
    </div>
  );
}
