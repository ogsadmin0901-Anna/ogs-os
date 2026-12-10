"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { UserAvatar } from "@/components/ui/user-avatar";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { AvatarCropDialog } from "@/components/profile/avatar-crop-dialog";
import { ROLE_BADGE, type ProfileData } from "@/components/profile/profile-types";
import { removeAvatar } from "@/actions/profile";
import { actionErrorMessage } from "@/lib/action-error";
import { uploadEntityFile } from "@/lib/upload-client";
import { loadImageFile, type EncodedAvatar } from "@/lib/avatar-image";
import { AVATAR_ACCEPT, avatarSourceError } from "@/lib/user-profile";
import { useTranslations } from "next-intl";

interface CropSource {
  image: HTMLImageElement;
  revoke: () => void;
}

const CameraIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 8h3l2-3h6l2 3h3a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z" />
    <circle cx="12" cy="13.5" r="3.5" />
  </svg>
);

/** Thẻ đầu trang hồ sơ: ảnh đại diện (bấm để đổi, có nút xoá) + tên, @username, vai trò, chức danh. */
export function ProfileHeaderCard({ profile }: { profile: ProfileData }) {
  const tlLibText = useTranslations("common.libText");
  const t = useTranslations("components.profile.profileHeaderCard");
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [avatarUrl, setAvatarUrl] = useState(profile.avatarUrl);
  const [crop, setCrop] = useState<CropSource | null>(null);
  const [uploading, setUploading] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);

  async function onPickFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // chọn lại đúng file đó vẫn kích hoạt onChange
    if (!file) return;
    const error = avatarSourceError(file);
    if (error) {
      toast.error(error);
      return;
    }
    try {
      const { image, revoke } = await loadImageFile(file);
      setCrop({ image, revoke });
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongDocDuocAnhNay")));
    }
  }

  function closeCrop() {
    crop?.revoke();
    setCrop(null);
  }

  async function upload({ blob, fileName }: EncodedAvatar) {
    setUploading(true);
    try {
      const { fileUrl } = await uploadEntityFile("avatar", profile.id, blob, fileName);
      setAvatarUrl(fileUrl);
      closeCrop();
      toast.success(t("daCapNhatAnhDai"));
      router.refresh();
    } catch (err) {
      // Giữ hộp cắt để thử lại (vd kho lưu trữ tạm từ chối ghi → 502).
      toast.error(actionErrorMessage(err, tlLibText("UPLOAD_FAILED_MESSAGE")));
    } finally {
      setUploading(false);
    }
  }

  async function remove() {
    setRemoving(true);
    try {
      await removeAvatar();
      setAvatarUrl(null);
      setConfirmRemove(false);
      toast.success(t("daXoaAnhDaiDien"));
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongXoaDuocAnhDai")));
    } finally {
      setRemoving(false);
    }
  }

  return (
    <section aria-label={t("anhDaiDienVaTai")} className="rounded-xl border border-slate-200/60 bg-white">
      <div className="flex flex-col items-center gap-5 px-5 py-6 text-center sm:flex-row sm:items-center sm:px-6 sm:text-left">
        <button type="button" onClick={() => inputRef.current?.click()} disabled={uploading}
          aria-label={t("doiAnhDaiDien")} data-testid="avatar-change"
          className="group relative shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2">
          <UserAvatar name={profile.name} avatarUrl={avatarUrl}
            className="h-24 w-24 rounded-full bg-gradient-to-br from-blue-500 to-blue-700 text-[30px] font-bold text-white ring-4 ring-slate-50" />
          <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-0.5 rounded-full bg-slate-900/55 text-[11px] font-semibold text-white opacity-0 transition-opacity duration-150 motion-reduce:transition-none group-hover:opacity-100 group-focus-visible:opacity-100">
            <CameraIcon />
            {t("doiAnh")}
          </span>
          {/* Gợi ý cho màn hình cảm ứng (không có hover). */}
          <span className="pointer-events-none absolute bottom-0.5 right-0.5 flex size-7 items-center justify-center rounded-full border-2 border-white bg-blue-600 text-white shadow-sm">
            <CameraIcon size={13} />
          </span>
        </button>
        <input ref={inputRef} type="file" accept={AVATAR_ACCEPT} onChange={onPickFile} className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="avatar-input" />

        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[20px] font-semibold leading-tight text-slate-900">{profile.name}</h2>
          <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
            <span className="font-mono text-[12px] text-slate-600">@{profile.username}</span>
            <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${ROLE_BADGE[profile.role] ?? "border-slate-200 bg-slate-50 text-slate-600"}`}>
              {profile.role}
            </span>
          </div>
          {profile.jobTitle && <p className="mt-1.5 text-[13px] text-slate-700">{profile.jobTitle}</p>}
          <div className="mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 sm:justify-start">
            <button type="button" onClick={() => inputRef.current?.click()} disabled={uploading}
              className="text-[12px] font-medium text-blue-600 transition-colors hover:text-blue-700 hover:underline disabled:opacity-50">
              {avatarUrl ? t("doiAnh") : t("taiAnhLen")}
            </button>
            {avatarUrl && (
              <button type="button" onClick={() => setConfirmRemove(true)}
                className="text-[12px] font-medium text-red-600 transition-colors hover:text-red-700 hover:underline">
                {t("xoaAnh")}
              </button>
            )}
            <span className="text-[12px] text-slate-500">{t("jPGPNGWebPToiDa")}</span>
          </div>
        </div>
      </div>

      {crop && <AvatarCropDialog image={crop.image} busy={uploading} onCancel={closeCrop} onConfirm={upload} />}
      <ConfirmDialog open={confirmRemove} variant="danger" title={t("xoaAnhDaiDien")}
        description={t("anhSeBiXoaKhoi")}
        confirmLabel={t("xoaAnh")} cancelLabel={t("huy")} busy={removing} busyLabel={t("dangXoa")}
        onConfirm={remove} onCancel={() => setConfirmRemove(false)} />
    </section>
  );
}
