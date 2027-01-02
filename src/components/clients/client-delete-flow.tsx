"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import {
  deleteCustomer,
  deleteCustomers,
  previewCustomerPurge,
  purgeCustomer,
  updateCustomer,
  type BulkDeleteCustomersResult,
  type CustomerPurgePreviewResult,
} from "@/actions/crm";
import { deleteCustomerBrand, setBrandHidden } from "@/actions/crm-customer-brands";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Button } from "@/components/ui/button";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { actionErrorMessage } from "@/lib/action-error";
import { nameWithCode, type RelatedItem } from "@/lib/crm/client-delete-model";

// OGS-322 — luồng Xoá Khách hàng / Nhãn hàng (chỉ CEO V6.3 thấy nút; máy chủ kiểm lại mọi lần): hộp xác nhận có tên + mã → máy chủ đếm dữ liệu
// liên quan → không có thì xoá (báo thành công, nơi gọi quay về trang trên) / có thì KHÔNG xoá, hiện số lượng từng loại + nút Ẩn nhãn (nhãn) /
// Chuyển sang Ngưng hoạt động (khách). Đang xử lý: khoá nút. Lỗi mạng / không có quyền: báo lỗi, dữ liệu không đổi.

export type ClientDeleteTarget =
  | { kind: "customer"; id: string; name: string; code: string | null }
  | { kind: "brand"; id: string; name: string; customerId: string; customerName: string; customerCode: string | null };

/** Danh sách "3 việc", "1 dự án"… theo ngôn ngữ giao diện. */
function RelatedList({ related, group }: { related: readonly RelatedItem[]; group?: "purge" | "blocked" }) {
  const t = useTranslations("components.clients.deleteFlow");
  return (
    <ul className="mt-2 list-disc space-y-0.5 pl-5 text-[13px] text-os-ink" data-delete-related={group ?? ""}>
      {related.map((r) => (
        <li key={r.kind}>{t(`kind.${r.kind}`, { count: r.count })}</li>
      ))}
    </ul>
  );
}

/** Hộp thông báo (không phải xác nhận xoá): 1 nút Đóng + tuỳ chọn 1 nút thao tác. Portal ra document.body. */
function InfoDialog({
  title,
  children,
  actionLabel,
  onAction,
  busy,
  busyLabel,
  actionDanger,
  actionDisabled,
  closeLabel,
  onClose,
}: {
  title: string;
  children: ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  busy?: boolean;
  /** Chữ nút thao tác khi đang xử lý (mặc định "Đang lưu…"). */
  busyLabel?: string;
  /** Nút thao tác kiểu nguy hiểm (đỏ) — vd Xoá hẳn. */
  actionDanger?: boolean;
  /** Khoá nút thao tác (vd còn mục chặn xoá). */
  actionDisabled?: boolean;
  closeLabel?: string;
  onClose: () => void;
}) {
  const t = useTranslations("components.clients.deleteFlow");
  const titleId = useId();
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true });
  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !busy) onClose();
      }}
    >
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={busy ? undefined : onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative max-h-[85vh] w-[min(92vw,420px)] overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-2xl"
      >
        <h3 id={titleId} className="text-[15px] font-semibold text-slate-900">
          {title}
        </h3>
        <div className="mt-1.5 text-[13px] leading-relaxed text-slate-600">{children}</div>
        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
            {closeLabel ?? t("dong")}
          </Button>
          {actionLabel && onAction && (
            <Button
              size="sm"
              variant={actionDanger ? "destructive" : "default"}
              onClick={onAction}
              disabled={busy || actionDisabled}
              aria-busy={busy || undefined}
            >
              {busy ? (busyLabel ?? t("dangLuu")) : actionLabel}
            </Button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Xoá 1 khách / 1 nhãn. `target` khác null = mở hộp xác nhận. `onDeleted` chạy sau khi máy chủ xoá xong (nơi gọi chuyển trang / tải lại);
 * `onChanged` chạy sau khi Ẩn nhãn / Chuyển sang Ngưng hoạt động thành công (nơi gọi tải lại).
 */
export function ClientDeleteFlow({
  target,
  onClose,
  onDeleted,
  onChanged,
}: {
  target: ClientDeleteTarget | null;
  onClose: () => void;
  onDeleted: (target: ClientDeleteTarget) => void;
  onChanged?: () => void;
}) {
  const t = useTranslations("components.clients.deleteFlow");
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState<{ target: ClientDeleteTarget; related: RelatedItem[] } | null>(null);
  const [altBusy, setAltBusy] = useState(false);

  if (!target && !blocked) return null;

  const customerLabel = (x: ClientDeleteTarget) => (x.kind === "customer" ? nameWithCode(x.name, x.code) : nameWithCode(x.customerName, x.customerCode));
  const confirmTitle = (x: ClientDeleteTarget) =>
    x.kind === "customer" ? t("xoaKhachHoi", { name: customerLabel(x) }) : t("xoaNhanHoi", { brand: x.name, customer: customerLabel(x) });

  async function confirm() {
    if (!target) return;
    setBusy(true);
    try {
      const result = target.kind === "customer" ? await deleteCustomer(target.id) : await deleteCustomerBrand(target.id);
      if (result.status === "deleted") {
        toast.success(target.kind === "customer" ? t("daXoaKhach", { name: customerLabel(target) }) : t("daXoaNhan", { name: target.name }));
        onDeleted(target);
      } else {
        setBlocked({ target, related: result.related });
        onClose();
      }
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongXoaDuoc")));
      onClose();
    } finally {
      setBusy(false);
    }
  }

  async function alternative() {
    if (!blocked) return;
    const x = blocked.target;
    setAltBusy(true);
    try {
      if (x.kind === "brand") {
        await setBrandHidden(x.customerId, x.id, true);
        toast.success(t("daAnNhan", { name: x.name }));
      } else {
        await updateCustomer(x.id, { status: "INACTIVE" });
        toast.success(t("daChuyenNgung", { name: customerLabel(x) }));
      }
      setBlocked(null);
      onChanged?.();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("chuaLuuDuoc")));
    } finally {
      setAltBusy(false);
    }
  }

  return (
    <>
      {target && (
        <ConfirmDialog
          open
          variant="danger"
          title={confirmTitle(target)}
          description={target.kind === "customer" ? t("moTaXoaKhach") : t("moTaXoaNhan")}
          confirmLabel={target.kind === "customer" ? t("xoaKhach") : t("xoaNhan")}
          cancelLabel={t("khongXoa")}
          busy={busy}
          busyLabel={t("dangXoa")}
          onConfirm={() => void confirm()}
          onCancel={onClose}
        />
      )}
      {blocked && (
        <InfoDialog
          title={blocked.target.kind === "customer" ? t("khongXoaDuocKhach", { name: customerLabel(blocked.target) }) : t("khongXoaDuocNhan", { name: blocked.target.name })}
          actionLabel={blocked.target.kind === "customer" ? t("chuyenNgung") : t("anNhan")}
          onAction={() => void alternative()}
          busy={altBusy}
          onClose={() => setBlocked(null)}
        >
          <p>{blocked.target.kind === "customer" ? t("khachCoDuLieu") : t("nhanCoDuLieu")}</p>
          <RelatedList related={blocked.related} />
          <p className="mt-3">{blocked.target.kind === "customer" ? t("goiYNgung") : t("goiYAnNhan")}</p>
        </InfoDialog>
      )}
    </>
  );
}

export interface BulkDeleteCustomer {
  id: string;
  name: string;
  code: string | null;
}

/**
 * Xoá nhiều khách (danh sách khách — CEO V6.3): hộp xác nhận liệt kê tên + mã từng khách; máy chủ xử lý từng khách — khách có dữ liệu liên quan bị
 * bỏ qua kèm lý do (hiện trong hộp kết quả), khách còn lại xoá. `onDone` chạy sau khi máy chủ trả kết quả (bỏ chọn khách đã xoá, tải lại).
 */
export function BulkCustomerDeleteFlow({
  open,
  spaceId,
  customers,
  onClose,
  onDone,
}: {
  open: boolean;
  spaceId: string;
  customers: readonly BulkDeleteCustomer[];
  onClose: () => void;
  onDone: (result: BulkDeleteCustomersResult) => void;
}) {
  const t = useTranslations("components.clients.deleteFlow");
  const [busy, setBusy] = useState(false);
  const [skipped, setSkipped] = useState<BulkDeleteCustomersResult["skipped"] | null>(null);

  async function confirm() {
    setBusy(true);
    try {
      const result = await deleteCustomers(
        spaceId,
        customers.map((c) => c.id),
      );
      if (result.deleted.length > 0) toast.success(t("daXoaNhieu", { n: result.deleted.length }));
      if (result.skipped.length > 0) setSkipped(result.skipped);
      onClose();
      onDone(result);
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongXoaDuoc")));
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <ConfirmDialog
        open={open}
        variant="danger"
        title={t("xoaNhieuHoi", { n: customers.length })}
        description={t("moTaXoaNhieu")}
        confirmLabel={t("xoaNhieu", { n: customers.length })}
        cancelLabel={t("khongXoa")}
        busy={busy}
        busyLabel={t("dangXoa")}
        onConfirm={() => void confirm()}
        onCancel={onClose}
      >
        <ul className="mt-3 max-h-48 space-y-0.5 overflow-y-auto rounded-lg border border-slate-200 px-3 py-2 text-[13px] text-slate-800" data-bulk-delete-list>
          {customers.map((c) => (
            <li key={c.id} className="truncate">
              {nameWithCode(c.name, c.code)}
            </li>
          ))}
        </ul>
      </ConfirmDialog>
      {skipped && (
        <InfoDialog title={t("khongXoaDuocNhieu", { n: skipped.length })} onClose={() => setSkipped(null)}>
          <p>{t("goiYNhieu")}</p>
          <ul className="mt-2 space-y-2" data-bulk-delete-skipped>
            {skipped.map((s) => (
              <li key={s.id} className="rounded-lg bg-slate-50 px-3 py-2">
                <p className="font-medium text-slate-900">{s.code ? nameWithCode(s.name, s.code) : s.name}</p>
                {s.related.length > 0 ? <RelatedList related={s.related} /> : <p className="text-slate-600">{t("khongTimThay")}</p>}
              </li>
            ))}
          </ul>
        </InfoDialog>
      )}
    </>
  );
}

/**
 * OGS-444 — CEO xoá hẳn 1 khách kèm dữ liệu phụ (nút ⋯ Xoá ở Tổng quan CEO > Danh mục khách hàng). Mở hộp → hỏi máy chủ xem trước (chỉ đếm)
 * → liệt kê từng loại dữ liệu sẽ xoá kèm + số lượng; còn mục chặn (hợp đồng, hoá đơn, lần thu…) → khoá nút Xoá hẳn và nói rõ vì sao. Bấm Xoá
 * hẳn → máy chủ đếm lại trong transaction: dữ liệu vừa đổi thành bị chặn → hộp chuyển sang danh sách chặn mới, không xoá gì.
 */
export function CustomerPurgeFlow({
  target,
  onClose,
  onDeleted,
}: {
  target: { id: string; name: string; code: string | null } | null;
  onClose: () => void;
  onDeleted: (target: { id: string; name: string; code: string | null }) => void;
}) {
  const t = useTranslations("components.clients.deleteFlow");
  const [loaded, setPreview] = useState<CustomerPurgePreviewResult | null>(null);
  const [busy, setBusy] = useState(false);
  const targetId = target?.id ?? null;

  useEffect(() => {
    setPreview(null);
    if (!targetId) return;
    let alive = true;
    previewCustomerPurge(targetId)
      .then((p) => {
        if (alive) setPreview(p);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        toast.error(actionErrorMessage(err, t("khongKiemDuoc")));
        onClose();
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ hỏi lại máy chủ khi đổi khách
  }, [targetId]);

  if (!target) return null;
  const label = nameWithCode(target.name, target.code);
  // Số liệu của lần mở trước (khách khác) không hiện thoáng qua trong lúc chờ máy chủ trả lời.
  const preview = loaded && loaded.target.id === target.id ? loaded : null;

  async function confirm() {
    if (!target) return;
    setBusy(true);
    try {
      const result = await purgeCustomer(target.id);
      if (result.status === "deleted") {
        toast.success(t("daXoaKhach", { name: label }));
        onDeleted(target);
      } else {
        setPreview(result);
      }
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongXoaDuoc")));
      onClose();
    } finally {
      setBusy(false);
    }
  }

  const blocked = preview !== null && !preview.canDelete;
  return (
    <InfoDialog
      title={t("xoaHanKhachHoi", { name: label })}
      actionLabel={t("xoaHan")}
      actionDanger
      actionDisabled={!preview || blocked}
      onAction={() => void confirm()}
      busy={busy}
      busyLabel={t("dangXoa")}
      closeLabel={t("khongXoa")}
      onClose={onClose}
    >
      {!preview ? (
        <p data-screen-state="loading" aria-live="polite">
          {t("dangKiem")}
        </p>
      ) : (
        <div data-purge-state={blocked ? "blocked" : "ready"}>
          {blocked && (
            <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800" role="alert" data-purge-blocked>
              <p className="font-medium">{t("chanXoaHan")}</p>
              {preview.blocked.length > 0 ? <RelatedList related={preview.blocked} group="blocked" /> : <p className="mt-1">{t("chuaDocDuocSo")}</p>}
              <p className="mt-2">{t("lyDoChan")}</p>
            </div>
          )}
          <p>{preview.purge.length > 0 ? t("seXoaKem") : t("khongCoDuLieuKem")}</p>
          {preview.purge.length > 0 && <RelatedList related={preview.purge} group="purge" />}
          {preview.unlinkedTasks > 0 && (
            <p className="mt-2" data-purge-unlinked={preview.unlinkedTasks}>
              {t("goNhanViec", { count: preview.unlinkedTasks })}
            </p>
          )}
          {!blocked && <p className="mt-3 font-medium text-red-700">{t("canhBaoXoaHan")}</p>}
        </div>
      )}
    </InfoDialog>
  );
}
