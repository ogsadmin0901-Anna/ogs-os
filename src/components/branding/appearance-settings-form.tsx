"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, ImageUp, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BrandMark } from "@/components/branding/branding-provider";
import { discardUploadedLogo, saveAppearanceSettings, type AppearanceSettings } from "@/actions/app-settings";
import { actionErrorMessage } from "@/lib/action-error";
import {
  APP_NAME_MAX,
  THEME_COLORS,
  logoFileError,
  logoUploadErrorMessage,
  normalizeAppNameInput,
  type ThemeColor,
} from "@/lib/branding-model";
import { useTranslations } from "next-intl";

// Form trang Cài đặt giao diện (OGS-9). Logo chọn xong chỉ xem trước; bấm Lưu mới tải lên (/api/upload-app-logo) rồi lưu cài đặt.
// File sai (không phải PNG/SVG, quá 1 MB) → báo lỗi, không lưu gì, logo cũ giữ nguyên.

const LOGO_ACCEPT = ".png,.svg,image/png,image/svg+xml";

export function AppearanceSettingsForm({ initial, defaultName }: { initial: AppearanceSettings; defaultName: string }) {
  const tlThemeColor = useTranslations("common.themeColor");
  const t = useTranslations("components.branding.appearanceSettingsForm");
  const router = useRouter();
  const id = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [saved, setSaved] = useState(initial);
  const [name, setName] = useState(initial.appName ?? "");
  /** Logo đã lưu được giữ (URL) hoặc null = logo gốc. */
  const [logoUrl, setLogoUrl] = useState<string | null>(initial.logoUrl);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeColor>(initial.themeColor);
  const [saving, setSaving] = useState(false);

  const pendingPreview = useMemo(() => (pendingFile && !logoError ? URL.createObjectURL(pendingFile) : null), [pendingFile, logoError]);
  useEffect(() => () => {
    if (pendingPreview) URL.revokeObjectURL(pendingPreview);
  }, [pendingPreview]);

  const nameCheck = normalizeAppNameInput(name);
  const shownName = (nameCheck.ok && nameCheck.value) || defaultName;
  const shownLogo = pendingPreview ?? logoUrl;
  const dirty =
    (nameCheck.ok ? nameCheck.value : name) !== saved.appName || pendingFile !== null || logoUrl !== saved.logoUrl || theme !== saved.themeColor;

  function pickFile(file: File | undefined) {
    if (!file) return;
    setPendingFile(file);
    setLogoError(logoFileError(file));
  }

  function resetLogo() {
    setPendingFile(null);
    setLogoError(null);
    setLogoUrl(null);
  }

  async function uploadLogo(file: File): Promise<string> {
    const form = new FormData();
    form.append("target", "app");
    form.append("file", file);
    let res: Response;
    try {
      res = await fetch("/api/upload-app-logo", { method: "POST", body: form });
    } catch {
      throw new Error(t("khongKetNoiDuocMay"));
    }
    const body = (await res.json().catch(() => null)) as { fileUrl?: unknown; error?: unknown } | null;
    if (!res.ok || typeof body?.fileUrl !== "string") {
      throw new Error(logoUploadErrorMessage(res.status, typeof body?.error === "string" ? body.error : null));
    }
    return body.fileUrl;
  }

  async function save() {
    if (!nameCheck.ok) {
      toast.error(nameCheck.error);
      return;
    }
    if (pendingFile) {
      const error = logoFileError(pendingFile);
      if (error) {
        setLogoError(error);
        toast.error(error, { description: t("chuaLuuLogoCuVan") });
        return;
      }
    }
    setSaving(true);
    let uploaded: string | null = null;
    try {
      if (pendingFile) uploaded = await uploadLogo(pendingFile);
      const nextLogo = uploaded ?? logoUrl;
      const result = await saveAppearanceSettings({ appName: nameCheck.value, logoUrl: nextLogo, themeColor: theme });
      uploaded = null;
      setSaved(result);
      setLogoUrl(result.logoUrl);
      setPendingFile(null);
      setLogoError(null);
      document.documentElement.dataset.theme = result.themeColor;
      toast.success(t("daLuu"));
      router.refresh();
    } catch (err) {
      // Logo đã lên R2 nhưng lưu lỗi → dọn file mồ côi (không chặn thông báo lỗi).
      if (uploaded) void discardUploadedLogo(uploaded).catch(() => {});
      toast.error(actionErrorMessage(err, t("khongLuuDuocCaiDat")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/70 bg-white">
        {/* Tên */}
        <section className="space-y-2 px-5 py-4">
          <div className="flex items-baseline justify-between gap-3">
            <label htmlFor={`${id}-name`} className="text-[13px] font-semibold text-slate-800">
              {t("tenUngDung")}
            </label>
            <span className={`text-[11px] tabular-nums ${nameCheck.ok ? "text-slate-400" : "text-red-600"}`}>
              {[...name.trim()].length}/{APP_NAME_MAX}
            </span>
          </div>
          <Input
            id={`${id}-name`}
            value={name}
            maxLength={APP_NAME_MAX + 10}
            placeholder={defaultName}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={!nameCheck.ok || undefined}
            className="h-9 max-w-md"
          />
          <p className={`text-[12px] ${nameCheck.ok ? "text-slate-500" : "text-red-600"}`}>
            {nameCheck.ok ? t("deTrongThiDungTen", { defaultName }) : nameCheck.error}
          </p>
        </section>

        {/* Logo */}
        <section className="space-y-3 px-5 py-4">
          <div>
            <p className="text-[13px] font-semibold text-slate-800">{t("logo")}</p>
            <p className="mt-0.5 text-[12px] text-slate-500">{t("pNGHoacSVGToiDa")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-lg border border-slate-200 bg-slate-50">
              <BrandMark key={shownLogo ?? "default"} src={shownLogo} />
            </span>
            <input
              ref={fileRef}
              type="file"
              accept={LOGO_ACCEPT}
              className="hidden"
              onChange={(e) => {
                pickFile(e.target.files?.[0]);
                e.target.value = ""; // chọn lại đúng file đó vẫn nhận
              }}
            />
            <Button type="button" variant="outline" size="lg" onClick={() => fileRef.current?.click()}>
              <ImageUp aria-hidden="true" />
              {t("taiLogoLen")}
            </Button>
            <Button type="button" variant="ghost" size="lg" onClick={resetLogo} disabled={!logoUrl && !pendingFile}>
              <RotateCcw aria-hidden="true" />
              {t("veMacDinh")}
            </Button>
          </div>
          {pendingFile && (
            <p role={logoError ? "alert" : undefined} className={`text-[12px] ${logoError ? "text-red-600" : "text-slate-500"}`}>
              {logoError ? `${pendingFile.name}: ${logoError}` : t("daChonBamLuuDe", { name: pendingFile.name })}
            </p>
          )}
        </section>

        {/* Màu */}
        <section className="space-y-3 px-5 py-4">
          <p id={`${id}-theme`} className="text-[13px] font-semibold text-slate-800">
            {t("mauChuDao")}
          </p>
          <div role="radiogroup" aria-labelledby={`${id}-theme`} className="flex flex-wrap gap-4">
            {THEME_COLORS.map((o) => ({ ...o, label: tlThemeColor(o.key) })).map((c) => {
              const on = c.key === theme;
              return (
                <button
                  key={c.key}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setTheme(c.key)}
                  className="group flex w-16 flex-col items-center gap-1.5 rounded-lg p-1 outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
                >
                  {/* data-theme riêng → bg-blue-600 ra đúng màu của ô (globals.css). */}
                  <span
                    data-theme={c.key}
                    className={`flex h-9 w-9 items-center justify-center rounded-full bg-blue-600 text-white transition-shadow ${
                      on ? "ring-2 ring-blue-600 ring-offset-2" : "group-hover:ring-2 group-hover:ring-blue-200 group-hover:ring-offset-2"
                    }`}
                  >
                    {on && <Check className="size-4" strokeWidth={3} aria-hidden="true" />}
                  </span>
                  <span className={`text-[12px] ${on ? "font-semibold text-slate-900" : "text-slate-600"}`}>{c.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        <div className="flex items-center justify-end gap-3 px-5 py-3">
          {dirty && !saving && <span className="text-[12px] text-slate-500">{t("coThayDoiChuaLuu")}</span>}
          <Button type="button" size="lg" onClick={save} disabled={saving || !dirty} className="min-w-24">
            {saving ? t("dangLuu") : t("luu")}
          </Button>
        </div>
      </div>

      {/* Xem trước — data-theme riêng nên đổi màu ngay khi chọn, chưa cần lưu. */}
      <aside data-theme={theme} aria-label={t("xemTruoc")} className="h-fit overflow-hidden rounded-xl border border-slate-200/70 bg-white">
        <p className="border-b border-slate-100 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{t("xemTruoc")}</p>
        <div className="flex h-14 items-center gap-2 border-b border-slate-100 px-3">
          <BrandMark key={shownLogo ?? "default"} src={shownLogo} />
          <span className="truncate text-[14px] font-bold tracking-tight text-slate-900">{shownName}</span>
        </div>
        <div className="space-y-1 p-3">
          <div className="rounded-lg bg-blue-50 px-3 py-2 text-[13px] font-semibold text-blue-700">{t("calendarDangChon")}</div>
          <div className="rounded-lg px-3 py-2 text-[13px] text-slate-600">{t("workflow")}</div>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 p-3">
          <span className="inline-flex h-8 items-center rounded-lg bg-blue-600 px-3 text-[13px] font-medium text-white">{t("nutChinh")}</span>
          <span className="text-[13px] font-medium text-blue-600 underline-offset-2 hover:underline">{t("motDuongLink")}</span>
          <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-700">{t("nhan")}</span>
        </div>
      </aside>
    </div>
  );
}
