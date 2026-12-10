"use client";

import { useEffect, useId, useState, type FormEvent, type InputHTMLAttributes } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FIELD_INPUT_CLASS, type ProfileData } from "@/components/profile/profile-types";
import { updateProfile } from "@/actions/profile";
import { actionErrorMessage } from "@/lib/action-error";
import { profileFieldErrors, profileUpdateSchema, type ProfileField, type ProfileUpdateInput } from "@/lib/user-profile";
import { useTranslations } from "next-intl";

type Values = Required<ProfileUpdateInput>;
type Errors = Partial<Record<ProfileField, string>>;

function toValues(p: Pick<ProfileData, "name" | "jobTitle" | "phone" | "contactEmail">): Values {
  return { name: p.name, jobTitle: p.jobTitle ?? "", phone: p.phone ?? "", contactEmail: p.contactEmail ?? "" };
}

const sameValues = (a: Values, b: Values) =>
  a.name === b.name && a.jobTitle === b.jobTitle && a.phone === b.phone && a.contactEmail === b.contactEmail;

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "name"> {
  field: ProfileField;
  label: string;
  hint?: string;
  required?: boolean;
  value: string;
  error?: string;
  onValue: (field: ProfileField, value: string) => void;
}

function Field({ field, label, hint, required, value, error, onValue, ...input }: FieldProps) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-[12px] font-medium text-slate-600">
        {label}
        {required && <span className="ml-0.5 text-red-600" aria-hidden="true">*</span>}
      </label>
      <Input id={id} name={field} value={value} onChange={(e) => onValue(field, e.target.value)}
        aria-invalid={error ? true : undefined} aria-describedby={describedBy} aria-required={required || undefined}
        className={FIELD_INPUT_CLASS} {...input} />
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-[12px] text-red-600">{error}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[12px] text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}

/** Form "Thông tin cá nhân": họ tên, chức danh, số điện thoại (VN), email liên hệ — lưu khi có thay đổi. */
export function ProfileInfoForm({ profile }: { profile: ProfileData }) {
  const t = useTranslations("components.profile.profileInfoForm");
  const router = useRouter();
  const [saved, setSaved] = useState<Values>(() => toValues(profile));
  const [values, setValues] = useState<Values>(saved);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const dirty = !sameValues(values, saved);

  // Còn thay đổi chưa lưu → trình duyệt hỏi lại khi đóng / tải lại trang.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function onValue(field: ProfileField, value: string) {
    const next = { ...values, [field]: value };
    setValues(next);
    // Đang báo lỗi ở ô này → kiểm lại ngay khi sửa để lỗi tự tắt.
    if (errors[field]) {
      const result = profileUpdateSchema.safeParse(next);
      setErrors((prev) => ({ ...prev, [field]: result.success ? undefined : profileFieldErrors(result.error)[field] }));
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const result = profileUpdateSchema.safeParse(values);
    if (!result.success) {
      setErrors(profileFieldErrors(result.error));
      toast.error(t("vuiLongKiemTraLai"));
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const user = await updateProfile(values);
      const next = toValues(user); // giá trị đã chuẩn hoá (vd 0912.345.678 → 0912345678)
      setSaved(next);
      setValues(next);
      toast.success(t("daLuuThongTinCa"));
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongLuuDuocThongTin")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="profile-info-title" className="rounded-xl border border-slate-200/60 bg-white">
      <header className="border-b border-slate-100 px-5 py-3.5">
        <h2 id="profile-info-title" className="text-[13px] font-semibold text-slate-800">{t("thongTinCaNhan")}</h2>
        <p className="mt-0.5 text-[12px] text-slate-500">{t("hienThiChoDongNghiep")}</p>
      </header>
      <form onSubmit={onSubmit} noValidate>
        <div className="grid gap-4 px-5 py-5 md:grid-cols-2">
          <Field field="name" label={t("hoTen")} required value={values.name} error={errors.name} onValue={onValue}
            autoComplete="name" maxLength={100} />
          <Field field="jobTitle" label={t("chucDanh")} value={values.jobTitle} error={errors.jobTitle} onValue={onValue}
            placeholder={t("vDQALead")} autoComplete="organization-title" maxLength={100} />
          <Field field="phone" label={t("soDienThoai")} value={values.phone} error={errors.phone} onValue={onValue}
            type="tel" inputMode="tel" autoComplete="tel" placeholder="0912 345 678" maxLength={30}
            hint={t("dang0912345678Hoac")} />
          <Field field="contactEmail" label={t("emailLienHe")} value={values.contactEmail} error={errors.contactEmail} onValue={onValue}
            type="email" inputMode="email" autoComplete="email" placeholder={t("tenCongtyVn")} maxLength={255} />
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3">
          {dirty && <span className="mr-auto text-[12px] text-amber-700">{t("coThayDoiChuaLuu")}</span>}
          <Button type="button" variant="ghost" size="sm" disabled={!dirty || saving}
            onClick={() => { setValues(saved); setErrors({}); }}>
            {t("huyThayDoi")}
          </Button>
          <Button type="submit" size="sm" disabled={!dirty || saving} aria-busy={saving || undefined}
            className="bg-blue-600 text-white hover:bg-blue-700">
            {saving ? t("dangLuu") : t("luuThayDoi")}
          </Button>
        </div>
      </form>
    </section>
  );
}
