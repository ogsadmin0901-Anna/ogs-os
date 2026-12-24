"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ImageUp, X } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { ClientsBackButton } from "@/components/clients/clients-nav";
import { ClientsCard } from "@/components/clients/clients-ui";
import { ChannelChips, Field, FORM_INPUT, ReadOnlyField } from "@/components/clients/clients-form-ui";
import { createBrandFromScreen } from "@/actions/clients-screen";
import { actionErrorMessage, localizeActionText } from "@/lib/action-error";
import { clientsTabHref } from "@/lib/crm/clients-screen-model";
import { OS_ACTION_CLASS } from "@/components/os/os-ui";
import { cn } from "@/lib/utils";

// Form Tạo Nhãn hàng (W19 — OGS-247, Mockup Phần 2): Khách hàng cha (chỉ đọc khi mở từ 1 khách đang chọn; không thì bắt buộc chọn trong các
// khách mình thấy), Tên nhãn, Ngành, Logo, PIC, Kênh. Không có mã nhãn. Lưu → "Đã thêm <tên nhãn>." rồi về màn Khách hàng (Tổng quan của khách
// cha). Máy chủ kiểm lại (createBrandFromScreen).

export function CreateBrandForm({
  spaceId,
  customers,
  fixedCustomer,
  people,
  industries,
}: {
  spaceId: string;
  /** Khách cha chọn được (đúng phạm vi xem). */
  customers: readonly { id: string; name: string; code: string | null }[];
  /** Khách đang chọn ở màn Khách hàng → ô Khách hàng cha chỉ đọc. */
  fixedCustomer: { id: string; name: string; code: string | null } | null;
  people: readonly { id: string; name: string }[];
  industries: readonly { id: string; name: string }[];
}) {
  const t = useTranslations("components.clients.brandCreate");
  const router = useRouter();
  const [customerId, setCustomerId] = useState(fixedCustomer?.id ?? "");
  const [name, setName] = useState("");
  const [industryId, setIndustryId] = useState("");
  const [picId, setPicId] = useState("");
  const [channels, setChannels] = useState<string[]>([]);
  const [logo, setLogo] = useState<{ url: string; preview: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<{ customer?: string; name?: string }>({});
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const label = (c: { name: string; code: string | null }) => (c.code ? `${c.name} · ${c.code}` : c.name);

  async function uploadLogo(file: File) {
    if (!customerId) {
      setErrors((e) => ({ ...e, customer: t("chonKhachTruocLogo") }));
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append("customerId", customerId);
      form.append("file", file);
      const res = await fetch("/api/upload-brand-logo", { method: "POST", body: form });
      const data = (await res.json().catch(() => null)) as { fileUrl?: string; error?: string } | null;
      if (!res.ok || !data?.fileUrl) throw new Error(data?.error ? localizeActionText(data.error) : t("khongTaiDuocLogo"));
      setLogo((old) => {
        if (old) URL.revokeObjectURL(old.preview);
        return { url: data.fileUrl as string, preview: URL.createObjectURL(file) };
      });
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : t("khongTaiDuocLogo"));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function submit() {
    const next = {
      customer: customerId ? undefined : t("chonKhachCha"),
      name: name.trim() ? undefined : t("canNhapTenNhan"),
    };
    setErrors(next);
    if (next.customer || next.name) return;
    start(async () => {
      try {
        const created = await createBrandFromScreen(spaceId, { customerId, name, industryId, channels, picId, logoUrl: logo?.url ?? null });
        toast.success(t("daThem", { name: created.name }));
        router.push(clientsTabHref(spaceId, "overview", created.customerId));
        router.refresh();
      } catch (err) {
        toast.error(actionErrorMessage(err, t("khongLuuDuoc")));
      }
    });
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="space-y-[var(--os-block-gap)]"
    >
      <ClientsCard title={t("the")} description={t("theMoTa")}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {fixedCustomer ? (
            <ReadOnlyField label={t("khachHangCha")} value={label(fixedCustomer)} />
          ) : (
            <Field label={t("khachHangCha")} required error={errors.customer}>
              {(id) => (
                <CustomSelect
                  id={id}
                  value={customerId}
                  onChange={(v) => {
                    setCustomerId(v);
                    // Logo gắn với khách cha lúc tải — đổi khách thì tải lại.
                    setLogo(null);
                    setErrors((e) => ({ ...e, customer: undefined }));
                  }}
                  options={[{ value: "", label: t("chonKhach") }, ...customers.map((c) => ({ value: c.id, label: label(c), keywords: c.code ?? undefined }))]}
                  alwaysSearchable
                />
              )}
            </Field>
          )}
          <Field label={t("tenNhan")} required error={errors.name}>
            {(id, desc) => (
              <input
                id={id}
                aria-describedby={desc}
                aria-invalid={!!errors.name}
                value={name}
                maxLength={120}
                onChange={(e) => {
                  setName(e.target.value);
                  if (errors.name && e.target.value.trim()) setErrors((x) => ({ ...x, name: undefined }));
                }}
                className={cn(FORM_INPUT, errors.name && "border-os-danger")}
              />
            )}
          </Field>
          <Field label={t("nganh")}>
            {(id) => (
              <CustomSelect
                id={id}
                value={industryId}
                onChange={setIndustryId}
                options={[{ value: "", label: t("chonNganh") }, ...industries.map((i) => ({ value: i.id, label: i.name }))]}
              />
            )}
          </Field>
          <Field label={t("pic")}>
            {(id) => (
              <CustomSelect
                id={id}
                value={picId}
                onChange={setPicId}
                options={[{ value: "", label: t("chuaChonPic") }, ...people.map((p) => ({ value: p.id, label: p.name }))]}
                alwaysSearchable
              />
            )}
          </Field>
          <Field label={t("logo")} hint={t("logoGoiY")}>
            {(id, desc) => (
              <div className="flex items-center gap-2">
                {logo && (
                  // eslint-disable-next-line @next/next/no-img-element -- ảnh xem trước tạm (blob) của tệp vừa chọn
                  <img src={logo.preview} alt="" className="h-9 w-9 shrink-0 rounded-md border border-os-line object-contain" />
                )}
                <input
                  ref={fileRef}
                  id={id}
                  aria-describedby={desc}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void uploadLogo(f);
                  }}
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-os-line bg-os-surface px-3 text-[13px] font-medium text-os-ink hover:bg-os-page disabled:opacity-60"
                >
                  <ImageUp size={14} aria-hidden />
                  {uploading ? t("dangTai") : logo ? t("doiLogo") : t("chonAnh")}
                </button>
                {logo && (
                  <button
                    type="button"
                    onClick={() => {
                      URL.revokeObjectURL(logo.preview);
                      setLogo(null);
                    }}
                    aria-label={t("boLogo")}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-os-muted hover:bg-os-page hover:text-os-danger"
                  >
                    <X size={14} aria-hidden />
                  </button>
                )}
              </div>
            )}
          </Field>
          <div className="sm:col-span-2 lg:col-span-3">
            <ChannelChips label={t("kenh")} value={channels} onChange={setChannels} />
          </div>
        </div>
      </ClientsCard>

      <div className="flex flex-wrap items-center gap-2">
        <ClientsBackButton />
        <button type="submit" disabled={pending || uploading} className={cn(OS_ACTION_CLASS, "h-10 px-4 text-[13px]")}>
          {pending ? t("dangLuu") : t("luuNhan")}
        </button>
      </div>
    </form>
  );
}
