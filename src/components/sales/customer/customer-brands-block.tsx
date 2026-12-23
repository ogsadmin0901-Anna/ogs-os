"use client";

// Mục "Nhãn" ở tab Tổng quan của hồ sơ khách (OGS-171): danh sách nhãn (brand) của khách — thêm, đổi tên, ẩn / hiện lại. Bấm tên Nhãn →
// trang Nhãn hàng (OGS-216). Nhãn ẩn không
// còn trong ô Nhãn của form Tạo việc; việc cũ vẫn giữ. Không có quyền sửa khách → chỉ xem. Máy chủ kiểm lại (actions/crm-customer-brands.ts).

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import {
  addBrandToCustomer,
  getCustomerBrands,
  renameBrandOfCustomer,
  setBrandHidden,
  type CustomerBrandView,
} from "@/actions/crm-customer-brands";
import { BTN_OUTLINE, BTN_SOLID, CARD, FOCUS_RING } from "@/components/sales/customer/customer-styles";
import { actionErrorMessage } from "@/lib/action-error";
import { BRAND_NAME_MAX } from "@/lib/tasks/task-area-model";
import { cn } from "@/lib/utils";

const INPUT =
  "h-9 w-full min-w-0 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-800 placeholder:text-slate-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100";

type Load = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; brands: CustomerBrandView[]; canEdit: boolean };

/** `brandBase` (OGS-216): đường dẫn gốc trang Nhãn (/spaces/<space>/customers/<khách>/brands) → tên Nhãn là link mở trang Nhãn. */
export function CustomerBrandsBlock({ customerId, brandBase }: { customerId: string; brandBase?: string }) {
  const t = useTranslations("components.sales.customer.customerBrandsBlock");
  const titleId = useId();
  const newId = useId();
  const [state, setState] = useState<Load>({ status: "loading" });
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getCustomerBrands(customerId)
      .then((v) => alive && setState({ status: "ready", brands: v.brands, canEdit: v.canEdit }))
      .catch((err: unknown) => alive && setState({ status: "error", message: actionErrorMessage(err, t("khongTaiDuoc")) }));
    return () => {
      alive = false;
    };
  }, [customerId, t]);

  const run = async (key: string, action: () => Promise<CustomerBrandView[]>, done?: () => void) => {
    setBusy(key);
    try {
      const brands = await action();
      setState((s) => (s.status === "ready" ? { ...s, brands } : s));
      done?.();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("chuaLuuDuoc")));
    } finally {
      setBusy(null);
    }
  };

  const canEdit = state.status === "ready" && state.canEdit;

  return (
    <section className={cn(CARD, "min-w-0 p-4")} aria-labelledby={titleId} data-customer-brands>
      <h2 id={titleId} className="mb-3 text-[13px] font-semibold text-slate-800">
        {t("nhan")}
      </h2>
      {state.status === "loading" ? (
        <p className="flex items-center gap-2 text-[13px] text-slate-500" role="status">
          <LoaderCircle size={14} className="animate-spin" aria-hidden /> {t("dangTai")}
        </p>
      ) : state.status === "error" ? (
        <p role="alert" className="text-[13px] text-red-700">
          {state.message}
        </p>
      ) : (
        <>
          {state.brands.length === 0 ? (
            <p className="text-[13px] text-slate-500">{t("chuaCoNhan")}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {state.brands.map((b) => (
                <li key={b.id} className="flex items-center gap-2 py-1.5">
                  {editing?.id === b.id ? (
                    <>
                      <label htmlFor={`${newId}-${b.id}`} className="sr-only">
                        {t("tenNhan")}
                      </label>
                      <input
                        id={`${newId}-${b.id}`}
                        value={editing.name}
                        onChange={(e) => setEditing({ id: b.id, name: e.target.value })}
                        maxLength={BRAND_NAME_MAX}
                        autoFocus
                        className={INPUT}
                        disabled={busy === b.id}
                      />
                      <button
                        type="button"
                        className={BTN_SOLID}
                        disabled={busy === b.id || !editing.name.trim()}
                        onClick={() => void run(b.id, () => renameBrandOfCustomer(customerId, b.id, editing.name), () => setEditing(null))}
                      >
                        {t("luu")}
                      </button>
                      <button type="button" className={BTN_OUTLINE} disabled={busy === b.id} onClick={() => setEditing(null)}>
                        {t("huy")}
                      </button>
                    </>
                  ) : (
                    <>
                      {brandBase ? (
                        <Link
                          href={`${brandBase}/${b.id}`}
                          data-open-brand-page={b.id}
                          title={t("moTrangNhan")}
                          className={cn(
                            "min-w-0 flex-1 truncate rounded text-[13px] hover:underline",
                            FOCUS_RING,
                            b.archived ? "text-slate-400 line-through" : "font-medium text-blue-700",
                          )}
                        >
                          {b.name}
                        </Link>
                      ) : (
                        <span className={cn("min-w-0 flex-1 truncate text-[13px]", b.archived ? "text-slate-400 line-through" : "text-slate-800")}>{b.name}</span>
                      )}
                      {b.archived && <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500">{t("daAn")}</span>}
                      {canEdit && (
                        <>
                          {!b.archived && (
                            <button
                              type="button"
                              className="shrink-0 text-[12px] font-medium text-blue-600 hover:underline disabled:opacity-50"
                              disabled={!!busy}
                              onClick={() => setEditing({ id: b.id, name: b.name })}
                            >
                              {t("doiTen")}
                            </button>
                          )}
                          <button
                            type="button"
                            className="shrink-0 text-[12px] font-medium text-slate-600 hover:underline disabled:opacity-50"
                            disabled={!!busy}
                            onClick={() => void run(b.id, () => setBrandHidden(customerId, b.id, !b.archived))}
                          >
                            {b.archived ? t("hienLai") : t("an")}
                          </button>
                        </>
                      )}
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          {canEdit && (
            <form
              className="mt-3 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!newName.trim()) return;
                void run("new", () => addBrandToCustomer(customerId, newName), () => setNewName(""));
              }}
            >
              <label htmlFor={newId} className="sr-only">
                {t("tenNhanMoi")}
              </label>
              <input
                id={newId}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                maxLength={BRAND_NAME_MAX}
                placeholder={t("tenNhanMoi")}
                className={INPUT}
                disabled={busy === "new"}
                autoComplete="off"
              />
              <button type="submit" className={BTN_SOLID} disabled={busy === "new" || !newName.trim()}>
                {busy === "new" && <LoaderCircle size={12} className="animate-spin" aria-hidden />}
                {t("themNhan")}
              </button>
            </form>
          )}
        </>
      )}
    </section>
  );
}
