"use client";

import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { OS_ACTION_CLASS } from "@/components/os/os-ui";
import { ScreenEmpty } from "@/components/screen-state";
import { useClientsMainAction } from "@/components/clients/clients-nav";
import { ClientTag, ClientsCard, ClientsTable, FillerTag, type ClientsColumn } from "@/components/clients/clients-ui";
import { Field, FORM_INPUT, ReadOnlyField } from "@/components/clients/clients-form-ui";
import { addClientContactFromScreen, updateClientInfoFromScreen } from "@/actions/clients-screen";
import { actionErrorMessage } from "@/lib/action-error";
import { brandPagePath } from "@/lib/crm/clients-screen-model";
import { CONTACT_ROLE_CHOICES, PAYMENT_TERM_CHOICES, emptyContact, paymentTermChoice, type ContactDraft } from "@/lib/crm/clients-create-model";
import { isInfoEmpty, type ClientInfo, type ClientInfoBrand, type ClientInfoContact, type ClientInfoDraft } from "@/lib/crm/clients-info-model";
import { cn } from "@/lib/utils";

// Tab "Thông tin & Đầu mối" (OGS-247, Mockup Phần 3 + Anna chốt 24/12): ô chọn Khách hàng (không có "Tất cả"), thẻ Thông tin pháp lý & thanh
// toán (7 dòng), thẻ Nhãn hàng của khách, thẻ Đầu mối liên hệ. Nút "+ Thêm đầu mối" và "Sửa thông tin" chỉ CEO và Commercial Manager (máy chủ
// kiểm lại). Form chỉ gồm các ô đang hiện ở tab; Mã CUS chỉ đọc. Không có tiền ở tab này.
// OGS-356: nay là khối "Thông tin & pháp lý" + Đầu mối của Client 360 (1 khách đã chọn ở ô Phạm vi khách hàng của khung). Nút "+ Thêm đầu mối"
// chuyển lên nút chính đầu màn ("＋ Đầu mối" — mở hộp qua useClientsMainAction); ?section=info (link cũ ?tab=info) cuộn tới khối này.

const NOOP = () => {};

const BUTTON_GHOST =
  "inline-flex h-9 items-center gap-1.5 rounded-lg border border-os-line bg-os-surface px-3 text-[13px] font-medium text-os-ink hover:bg-os-page";

export function ClientsInfoTab({
  spaceId,
  info,
  canManage,
  people,
  focus = false,
}: {
  spaceId: string;
  info: ClientInfo | null;
  canManage: boolean;
  /** Người chọn được ở ô PIC phía OGS (form Sửa thông tin) — chỉ gửi khi canManage. */
  people: readonly { id: string; name: string }[];
  /** ?section=info: cuộn tới khối này khi mở. */
  focus?: boolean;
}) {
  const t = useTranslations("components.clients.info");
  const tCreate = useTranslations("components.clients.create");
  const tChannel = useTranslations("common.brandChannel");
  const [dialog, setDialog] = useState<"contact" | "edit" | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const openContact = useCallback(() => setDialog("contact"), []);
  useClientsMainAction("addContact", canManage && info ? openContact : NOOP);
  useEffect(() => {
    if (focus) rootRef.current?.scrollIntoView({ block: "start" });
  }, [focus]);

  if (!info) return <ScreenEmpty title={t("khongCoKhach")} />;

  const label = info.code ? `${info.name} · ${info.code}` : info.name;
  const dash = <span className="text-os-muted">—</span>;
  // OGS-293: ô khoá theo quyền ghi ngắn "Ẩn"; câu giải thích nằm ở chữ gợi ý khi rê chuột / trình đọc màn hình.
  const billingHidden = (
    <span className="text-os-muted" title={t("anTheoQuyenGiaiThich")}>
      {t("anTheoQuyen")}
      <span className="sr-only">{` (${t("anTheoQuyenGiaiThich")})`}</span>
    </span>
  );
  const termLabel = (days: number | null) => {
    const choice = paymentTermChoice(days);
    if (days !== null && choice === "") return t("soNgay", { n: days });
    return days === null ? dash : tCreate(`dieuKhoan.${choice === "" ? "sau" : `d${choice}`}`);
  };

  const legalRows: { key: string; field: string; value: ReactNode }[] = [
    { key: "customer", field: t("khachHang"), value: label },
    { key: "legal", field: t("phapNhan"), value: info.legalEntity || dash },
    { key: "tax", field: t("maSoThue"), value: info.billingVisible ? info.taxCode || dash : billingHidden },
    { key: "address", field: t("diaChi"), value: info.billingVisible ? info.address || dash : billingHidden },
    { key: "email", field: t("emailHoaDon"), value: info.billingEmail || dash },
    { key: "term", field: t("dieuKhoanThanhToan"), value: termLabel(info.paymentTerm) },
    { key: "pic", field: t("picPhiaOgs"), value: info.pic?.name ?? dash },
  ];

  const brandColumns: ClientsColumn<ClientInfoBrand>[] = [
    { key: "name", header: t("nhanHang"), cell: (b) => <span className="font-medium">{b.name}</span> },
    { key: "industry", header: t("nganh"), cell: (b) => b.industry ?? dash },
    { key: "channels", header: t("kenh"), cell: (b) => (b.channels.length > 0 ? b.channels.map((c) => (tChannel.has(c) ? tChannel(c) : c)).join(", ") : dash) },
    { key: "pic", header: t("picOgs"), cell: (b) => b.picName ?? dash },
    { key: "projects", header: t("soDuAn"), numeric: true, cell: (b) => b.projectCount },
    { key: "state", header: t("trangThai"), cell: (b) => <ClientTag>{t(`trangThaiNhan.${b.state}`)}</ClientTag> },
  ];

  const contactColumns: ClientsColumn<ClientInfoContact>[] = [
    {
      key: "name",
      header: t("hoTen"),
      cell: (c) => (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <span className="font-medium">{c.fullName}</span>
          {c.isPrimary && <ClientTag>{t("chinh")}</ClientTag>}
        </span>
      ),
    },
    { key: "title", header: t("chucDanh"), cell: (c) => c.title || dash },
    // Đầu mối gắn với cả khách (bảng đầu mối chưa có trường nhãn) → phụ trách mọi nhãn của khách.
    { key: "brand", header: t("phuTrachNhan"), cell: () => t("tatCaNhan") },
    { key: "phone", header: t("dienThoai"), cell: (c) => c.phone || dash },
    { key: "email", header: t("email"), cell: (c) => c.email || dash },
    { key: "zalo", header: t("zalo"), cell: (c) => (c.zalo ? t("co") : t("khong")) },
    { key: "role", header: t("vaiTro"), cell: (c) => (c.role ? tCreate(`vaiTro.${c.role}`) : dash) },
  ];

  // OGS-299 — điện thoại: bảng gọn 3 cột. Nhãn hàng: Nhãn hàng (ngành nhỏ xám dưới) · PIC OGS · Trạng thái, bấm dòng mở trang Nhãn hàng.
  // Đầu mối: Họ tên · Chức danh · Điện thoại, bấm dòng mở phần xem đủ ngay dưới.
  const brandCompactColumns: ClientsColumn<ClientInfoBrand>[] = [
    {
      key: "name",
      header: t("nhanHang"),
      cell: (b) => (
        <span className="block min-w-0 leading-tight">
          <span className="block truncate text-[14px] font-semibold text-os-ink" title={b.name}>
            {b.name}
          </span>
          <span className="mt-0.5 block truncate text-[12px] text-os-muted">{b.industry ?? "—"}</span>
        </span>
      ),
    },
    {
      key: "pic",
      header: t("picOgs"),
      cell: (b) =>
        b.picName ? (
          <span className="block max-w-[88px] truncate" title={b.picName}>
            {b.picName}
          </span>
        ) : (
          dash
        ),
    },
    { key: "state", header: t("trangThai"), cell: (b) => <ClientTag>{t(`trangThaiNhan.${b.state}`)}</ClientTag> },
  ];
  const contactCompactColumns: ClientsColumn<ClientInfoContact>[] = [
    {
      key: "name",
      header: t("hoTen"),
      cell: (c) => (
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="min-w-0 truncate text-[14px] font-semibold text-os-ink" title={c.fullName}>
            {c.fullName}
          </span>
          {c.isPrimary && <ClientTag className="shrink-0">{t("chinh")}</ClientTag>}
        </span>
      ),
    },
    {
      key: "title",
      header: t("chucDanh"),
      cell: (c) =>
        c.title ? (
          <span className="block max-w-[88px] truncate" title={c.title}>
            {c.title}
          </span>
        ) : (
          dash
        ),
    },
    {
      key: "phone",
      header: t("dienThoai"),
      cell: (c) =>
        c.phone ? (
          <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} className="tabular-nums text-os-ink underline-offset-2 hover:underline">
            {c.phone}
          </a>
        ) : (
          dash
        ),
    },
  ];

  return (
    <div ref={rootRef} id="client-info" className="scroll-mt-4 space-y-[var(--os-block-gap)]">
      {canManage && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setDialog("edit")} className={BUTTON_GHOST}>
            <Pencil size={14} aria-hidden />
            {t("suaThongTin")}
          </button>
        </div>
      )}


      {isInfoEmpty(info) && (
        <p data-screen-state="empty" className="rounded-lg bg-os-page px-3 py-2 text-[13px] text-os-muted">
          {t("chuaCoThongTin", { name: info.name })}
        </p>
      )}

      <ClientsCard title={t("thePhapLy")} tag={<FillerTag>{t("thePhapLyTag")}</FillerTag>}>
        <ClientsTable
          ariaLabel={t("thePhapLy")}
          columns={[
            { key: "field", header: t("truong"), cell: (r) => <span className="text-os-muted">{r.field}</span>, className: "w-[40%]" },
            { key: "value", header: t("giaTri"), cell: (r) => r.value },
          ]}
          rows={legalRows}
          rowKey={(r) => r.key}
          minWidth="min-w-0"
          mobileList={
            // OGS-293: điện thoại — mỗi ô 1 dòng, tên trường trái, giá trị phải (không lặp chữ "Trường / Giá trị").
            <dl aria-label={t("thePhapLy")} className="divide-y divide-os-line-soft text-[13px]">
              {legalRows.map((r) => (
                <div key={r.key} className="flex items-start justify-between gap-3 py-2 first:pt-0 last:pb-0">
                  <dt className="shrink-0 text-os-muted">{r.field}</dt>
                  <dd className="min-w-0 break-words text-right text-os-ink">{r.value}</dd>
                </div>
              ))}
            </dl>
          }
        />
      </ClientsCard>

      <ClientsCard title={t("theNhanHang")} tag={<FillerTag>{t("theNhanHangTag")}</FillerTag>}>
        {info.brands.length === 0 ? (
          <p data-screen-state="empty" className="py-3 text-[13px] text-os-muted">
            {t("chuaCoNhan")}
          </p>
        ) : (
          <ClientsTable
            ariaLabel={t("theNhanHang")}
            columns={brandColumns}
            compact={{ columns: brandCompactColumns }}
            rows={info.brands}
            rowKey={(b) => b.id}
            rowHref={(b) => brandPagePath(spaceId, info.id, b.id)}
            rowLabel={(b) => t("moNhan", { name: b.name })}
          />
        )}
      </ClientsCard>

      <ClientsCard title={t("theDauMoi")} tag={<FillerTag>{t("theDauMoiTag")}</FillerTag>}>
        {info.contacts.length === 0 ? (
          <p data-screen-state="empty" className="py-3 text-[13px] text-os-muted">
            {t("chuaCoDauMoi")}
          </p>
        ) : (
          <ClientsTable
            ariaLabel={t("theDauMoi")}
            columns={contactColumns}
            compact={{ columns: contactCompactColumns }}
            rows={info.contacts}
            rowKey={(c) => c.id}
            minWidth="min-w-[760px]"
          />
        )}
        <p className="mt-3 text-[12px] text-os-muted">{canManage ? t("ghiChuSua") : t("ghiChuChiXem")}</p>
      </ClientsCard>

      {dialog === "contact" && <AddContactDialog spaceId={spaceId} customerId={info.id} hasPrimary={info.contacts.some((c) => c.isPrimary)} onClose={() => setDialog(null)} />}
      {dialog === "edit" && <EditInfoDialog spaceId={spaceId} info={info} people={people} onClose={() => setDialog(null)} />}
    </div>
  );
}

function AddContactDialog({ spaceId, customerId, hasPrimary, onClose }: { spaceId: string; customerId: string; hasPrimary: boolean; onClose: () => void }) {
  const t = useTranslations("components.clients.info");
  const tCreate = useTranslations("components.clients.create");
  const router = useRouter();
  const [draft, setDraft] = useState<ContactDraft>(() => ({ ...emptyContact(0), primary: !hasPrimary }));
  const [nameError, setNameError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (patch: Partial<ContactDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const yesNo = [
    { value: "yes", label: tCreate("co") },
    { value: "no", label: tCreate("khong") },
  ];
  const roleOptions = [{ value: "", label: tCreate("chonVaiTro") }, ...CONTACT_ROLE_CHOICES.map((r) => ({ value: r, label: tCreate(`vaiTro.${r}`) }))];

  function submit() {
    if (!draft.fullName.trim()) {
      setNameError(tCreate("canNhapHoTen"));
      return;
    }
    start(async () => {
      try {
        await addClientContactFromScreen(spaceId, customerId, draft);
        toast.success(t("daThemDauMoi", { name: draft.fullName.trim() }));
        onClose();
        router.refresh();
      } catch (err) {
        toast.error(actionErrorMessage(err, t("khongLuuDuoc")));
      }
    });
  }

  return (
    <FormDialog title={t("themDauMoi")} pending={pending} onClose={onClose} onSubmit={submit} submitLabel={t("luuDauMoi")}>
      <Field label={tCreate("hoTen")} required error={nameError}>
        {(id, describedBy) => (
          <input
            id={id}
            value={draft.fullName}
            maxLength={200}
            autoFocus
            aria-invalid={!!nameError}
            aria-describedby={describedBy}
            placeholder={tCreate("hoTenGoiY")}
            onChange={(e) => {
              set({ fullName: e.target.value });
              setNameError(null);
            }}
            className={FORM_INPUT}
          />
        )}
      </Field>
      <Field label={tCreate("chucDanh")}>
        {(id) => <input id={id} value={draft.title} maxLength={200} placeholder={tCreate("chucDanhGoiY")} onChange={(e) => set({ title: e.target.value })} className={FORM_INPUT} />}
      </Field>
      <Field label={tCreate("dienThoai")}>
        {(id) => <input id={id} type="tel" value={draft.phone} maxLength={50} placeholder={tCreate("dienThoaiGoiY")} onChange={(e) => set({ phone: e.target.value })} className={FORM_INPUT} />}
      </Field>
      <Field label={tCreate("email")}>
        {(id) => <input id={id} type="email" value={draft.email} maxLength={200} placeholder={tCreate("emailGoiY")} onChange={(e) => set({ email: e.target.value })} className={FORM_INPUT} />}
      </Field>
      <Field label={tCreate("vaiTroNhan")}>
        {(id) => <CustomSelect id={id} value={draft.role} onChange={(v) => set({ role: v as ContactDraft["role"] })} options={roleOptions} />}
      </Field>
      <Field label={tCreate("zalo")}>
        {(id) => <CustomSelect id={id} value={draft.zalo ? "yes" : "no"} onChange={(v) => set({ zalo: v === "yes" })} options={yesNo} />}
      </Field>
      <Field label={tCreate("dauMoiChinh")} hint={hasPrimary ? t("chinhMoiThayCu") : undefined}>
        {(id) => <CustomSelect id={id} value={draft.primary ? "yes" : "no"} onChange={(v) => set({ primary: v === "yes" })} options={yesNo} />}
      </Field>
    </FormDialog>
  );
}

function EditInfoDialog({ spaceId, info, people, onClose }: { spaceId: string; info: ClientInfo; people: readonly { id: string; name: string }[]; onClose: () => void }) {
  const t = useTranslations("components.clients.info");
  const tCreate = useTranslations("components.clients.create");
  const router = useRouter();
  const [draft, setDraft] = useState<ClientInfoDraft>(() => ({
    name: info.name,
    legalEntity: info.legalEntity ?? "",
    taxCode: info.taxCode ?? "",
    address: info.address ?? "",
    billingEmail: info.billingEmail ?? "",
    paymentTerm: paymentTermChoice(info.paymentTerm),
    picId: info.pic?.id ?? "",
  }));
  const [nameError, setNameError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = <K extends keyof ClientInfoDraft>(key: K, value: ClientInfoDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const termOptions = PAYMENT_TERM_CHOICES.map((v) => ({ value: v, label: tCreate(`dieuKhoan.${v === "" ? "sau" : `d${v}`}`) }));
  // PIC hiện tại có thể không còn trong danh sách (đã rời space) — vẫn giữ để không vô tình đổi người phụ trách.
  const peopleOptions = [
    ...(info.pic && !people.some((p) => p.id === info.pic!.id) ? [{ value: info.pic.id, label: info.pic.name }] : []),
    ...(info.pic ? [] : [{ value: "", label: tCreate("chuaChonPic") }]),
    ...people.map((p) => ({ value: p.id, label: p.name })),
  ];

  function submit() {
    if (!draft.name.trim()) {
      setNameError(tCreate("canNhapTenKhach"));
      return;
    }
    start(async () => {
      try {
        await updateClientInfoFromScreen(spaceId, info.id, draft);
        toast.success(t("daLuuThongTin"));
        onClose();
        router.refresh();
      } catch (err) {
        toast.error(actionErrorMessage(err, t("khongLuuDuoc")));
      }
    });
  }

  return (
    <FormDialog title={t("suaThongTin")} pending={pending} onClose={onClose} onSubmit={submit} submitLabel={t("luuThongTin")} wide>
      <Field label={tCreate("tenKhach")} required error={nameError} className="sm:col-span-2">
        {(id, describedBy) => (
          <input
            id={id}
            value={draft.name}
            maxLength={200}
            autoFocus
            aria-invalid={!!nameError}
            aria-describedby={describedBy}
            onChange={(e) => {
              set("name", e.target.value);
              setNameError(null);
            }}
            className={FORM_INPUT}
          />
        )}
      </Field>
      <ReadOnlyField label={t("maCusChiDoc")} value={info.code ?? "—"} />
      <Field label={t("picPhiaOgs")}>{(id) => <CustomSelect id={id} value={draft.picId} onChange={(v) => set("picId", v)} options={peopleOptions} />}</Field>
      <Field label={t("phapNhan")} className="sm:col-span-2">
        {(id) => <input id={id} value={draft.legalEntity} maxLength={300} placeholder={tCreate("phapNhanGoiY")} onChange={(e) => set("legalEntity", e.target.value)} className={FORM_INPUT} />}
      </Field>
      <Field label={t("maSoThue")} hint={info.billingVisible ? undefined : tCreate("chiNguoiCoQuyenHoaDon")}>
        {(id, describedBy) => (
          <input
            id={id}
            value={draft.taxCode}
            maxLength={50}
            inputMode="numeric"
            disabled={!info.billingVisible}
            aria-describedby={describedBy}
            placeholder={tCreate("maSoThueGoiY")}
            onChange={(e) => set("taxCode", e.target.value)}
            className={FORM_INPUT}
          />
        )}
      </Field>
      <Field label={t("emailHoaDon")}>
        {(id) => (
          <input id={id} type="email" value={draft.billingEmail} maxLength={200} placeholder={tCreate("emailHoaDonGoiY")} onChange={(e) => set("billingEmail", e.target.value)} className={FORM_INPUT} />
        )}
      </Field>
      <Field label={t("diaChi")} className="sm:col-span-2" hint={info.billingVisible ? undefined : tCreate("chiNguoiCoQuyenHoaDon")}>
        {(id, describedBy) => (
          <input
            id={id}
            value={draft.address}
            maxLength={2000}
            disabled={!info.billingVisible}
            aria-describedby={describedBy}
            placeholder={tCreate("diaChiGoiY")}
            onChange={(e) => set("address", e.target.value)}
            className={FORM_INPUT}
          />
        )}
      </Field>
      <Field label={t("dieuKhoanThanhToan")} className="sm:col-span-2">
        {(id) => <CustomSelect id={id} value={draft.paymentTerm} onChange={(v) => set("paymentTerm", v)} options={termOptions} />}
      </Field>
    </FormDialog>
  );
}

function FormDialog({
  title,
  pending,
  onClose,
  onSubmit,
  submitLabel,
  wide = false,
  children,
}: {
  title: string;
  pending: boolean;
  onClose: () => void;
  onSubmit: () => void;
  submitLabel: string;
  wide?: boolean;
  children: ReactNode;
}) {
  const t = useTranslations("components.clients.info");
  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className={cn("max-h-[90dvh] overflow-y-auto", wide ? "sm:max-w-[640px]" : "sm:max-w-[480px]")}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
          className="space-y-4"
        >
          <div className={cn("grid gap-3", wide && "sm:grid-cols-2")}>{children}</div>
          <DialogFooter>
            <button type="button" onClick={onClose} disabled={pending} className={BUTTON_GHOST}>
              {t("huy")}
            </button>
            <button type="submit" disabled={pending} className={cn(OS_ACTION_CLASS, "h-9 px-4 text-[13px]")}>
              {pending ? t("dangLuu") : submitLabel}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
