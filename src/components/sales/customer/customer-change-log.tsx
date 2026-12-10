"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { getCustomerChangeLogs, type CustomerChangeLogItem } from "@/actions/crm-customer-activities";
import { formatVnDateTime } from "@/components/sales/customer/customer-format";
import { Icon } from "@/components/sales/customer/customer-icons";
import { Avatar, BTN_OUTLINE, CARD } from "@/components/sales/customer/customer-ui";
import { ChangeText } from "@/components/sales/customer/customer-sidebar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import type { ChangeNameMaps } from "@/components/sales/customer/customer-change-format";
import { actionErrorMessage } from "@/lib/action-error";
import { useTranslations } from "next-intl";

// Tab "Lịch sử thay đổi": toàn bộ lịch sử đổi thông tin khách (tên, liên hệ, PIC, tags, trường tuỳ chỉnh…),
// mới nhất trước, "Xem thêm" nạp trang kế (30 dòng / trang).

interface CustomerChangeLogProps {
  customerId: string;
  initial: { items: CustomerChangeLogItem[]; total: number };
  members: { id: string; name: string }[];
  customFields: { id: string; name: string }[];
  /** Nguồn khách: id → tên. */
  refs?: { id: string; name: string }[];
}

export function CustomerChangeLog({ customerId, initial, members, customFields, refs }: CustomerChangeLogProps) {
  const t = useTranslations("components.sales.customer.customerChangeLog");
  const [items, setItems] = useState(initial.items);
  const [total, setTotal] = useState(initial.total);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const maps: ChangeNameMaps = useMemo(
    () => ({
      people: new Map(members.map((m) => [m.id, m.name])),
      fields: new Map(customFields.map((f) => [f.id, f.name])),
      refs: new Map((refs ?? []).map((r) => [r.id, r.name])),
    }),
    [members, customFields, refs],
  );

  async function more() {
    setLoading(true);
    try {
      const res = await getCustomerChangeLogs({ customerId, page: page + 1 });
      setItems((prev) => [...prev, ...res.items.filter((i) => !prev.some((p) => p.id === i.id))]);
      setTotal(res.total);
      setPage((p) => p + 1);
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongTaiThemDuoc")));
    } finally {
      setLoading(false);
    }
  }

  if (items.length === 0) {
    return (
      <div className={`${CARD} flex flex-col items-center gap-2 px-6 py-10 text-center`}>
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-500"><Icon name="history" size={18} /></span>
        <p className="text-[13px] text-slate-600">{t("chuaCoThayDoiNao")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-[12px] text-slate-600">{t("thayDoiMoiNhatTruoc", { total })}</p>
      <ol className={`${CARD} divide-y divide-slate-100`} aria-label={t("lichSuThayDoiThong")}>
        {items.map((l) => (
          <li key={l.id} className="flex items-start gap-3 px-4 py-3 text-[13px]">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500">
              <Icon name={l.field === "created" ? "plus" : "pencil"} size={13} />
            </span>
            <div className="min-w-0 flex-1">
              <ChangeText log={l} maps={maps} />
              <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-slate-500">
                <UserCardTrigger userId={l.user.id} name={l.user.name} className="inline-flex min-w-0 items-center gap-1.5">
                  <Avatar name={l.user.name} avatarUrl={l.user.avatarUrl} size={16} />
                  <span className="hover:underline">{l.user.name}</span>
                </UserCardTrigger>
                · {formatVnDateTime(l.createdAt)}
              </p>
            </div>
          </li>
        ))}
      </ol>
      {items.length < total && (
        <div className="flex justify-center">
          <button type="button" onClick={() => void more()} disabled={loading} className={BTN_OUTLINE}>
            {loading ? t("dangTai") : t("xemThem", { value: total - items.length })}
          </button>
        </div>
      )}
    </div>
  );
}
