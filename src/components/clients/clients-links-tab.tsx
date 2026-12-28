"use client";

import { useCallback, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { ScreenEmpty } from "@/components/screen-state";
import { useClientsMainAction } from "@/components/clients/clients-nav";
import { WorkingLinkBoard, type WorkingLinkBoardCopy, type WorkingLinkRowApi } from "@/components/working-links/working-link-board";
import type { WorkingLinkColumnApi } from "@/components/working-links/working-link-columns";
import {
  createCustomerWorkingLink,
  deleteCustomerWorkingLink,
  setCustomerWorkingLinkStatus,
  updateCustomerWorkingLink,
} from "@/actions/customer-working-links";
import {
  createWorkingLinkColumn,
  deleteWorkingLinkColumn,
  reorderWorkingLinkColumns,
  setWorkingLinkColumnHidden,
  updateWorkingLinkColumn,
} from "@/actions/customer-working-link-columns";
import type { CustomerWorkingLinks } from "@/lib/crm/customer-working-link-model";

// Tab "Working link" (OGS-271) của màn Khách hàng: link file làm việc (Drive, Sheet, Slides…) của khách đang chọn, như bảng "Working link"
// ở Notion OGS | Clients. Ô chọn Khách hàng (không có "Tất cả" — chưa chọn khách thì nhắc chọn). Cột linh hoạt như Notion (Anna bổ sung
// 26/12): mặc định Name · URL · Type · Source · Status · Created time; CEO / Manager sửa cột — áp dụng mọi khách. Mặc định ẩn dòng Closed.
// OGS-302: phần bảng / ô / hộp Sửa cột tách ra src/components/working-links/ (dùng chung với Working File của Tài chính / Nhân sự) —
// tab này chỉ gắn action của khách + chữ riêng; hành vi giữ nguyên.
// OGS-356: ô chọn khách nằm ở khung chung (Phạm vi khách hàng); nút Thêm link là nút chính đầu màn ("＋ Thêm link" — useClientsMainAction).

export function ClientsLinksTab({
  spaceId,
  hasCustomers,
  data,
}: {
  spaceId: string;
  hasCustomers: boolean;
  /** null = chưa chọn khách. */
  data: CustomerWorkingLinks | null;
}) {
  const t = useTranslations("components.clients.links");
  if (!hasCustomers) return <ScreenEmpty title={t("khongCoKhach")} />;
  return data ? <LinksBody key={data.customer.id} spaceId={spaceId} data={data} /> : <ScreenEmpty title={t("chonKhach")} hint={t("chonKhachGoiY")} />;
}

function LinksBody({ spaceId, data }: { spaceId: string; data: CustomerWorkingLinks }) {
  const t = useTranslations("components.clients.links");
  const customerId = data.customer.id;
  const [addRequest, setAddRequest] = useState(0);
  const requestAdd = useCallback(() => setAddRequest((n) => n + 1), []);
  useClientsMainAction("addLink", requestAdd);
  const api = useMemo<WorkingLinkRowApi>(
    () => ({
      create: (draft) => createCustomerWorkingLink(spaceId, customerId, draft),
      update: (linkId, draft) => updateCustomerWorkingLink(spaceId, linkId, draft),
      setStatus: (linkId, status) => setCustomerWorkingLinkStatus(spaceId, linkId, status),
      remove: (linkId) => deleteCustomerWorkingLink(spaceId, linkId),
    }),
    [spaceId, customerId],
  );
  const columnApi = useMemo<WorkingLinkColumnApi>(
    () => ({
      create: (draft) => createWorkingLinkColumn(spaceId, draft),
      update: (columnId, draft) => updateWorkingLinkColumn(spaceId, columnId, draft),
      setHidden: (columnId, hidden) => setWorkingLinkColumnHidden(spaceId, columnId, hidden),
      reorder: (ids) => reorderWorkingLinkColumns(spaceId, ids),
      remove: (columnId) => deleteWorkingLinkColumn(spaceId, columnId),
    }),
    [spaceId],
  );
  const copy: WorkingLinkBoardCopy = {
    title: t("tieuDe"),
    description: t("moTa"),
    tableLabel: t("bang"),
    empty: t("chuaCoLink"),
    emptyHintAdd: t("chuaCoLinkGoiYThem"),
    emptyHint: t("chuaCoLinkGoiY"),
    truncated: t("gioiHan"),
    note: t("ghiChuInternal"),
    addTitle: t("themLink"),
    editTitle: t("suaLink"),
    deleteDescription: (name) => t("xoaMoTa", { name }),
    columns: { title: t("cotTieuDe"), description: t("cotMoTa"), deleteDescription: t("xoaCotMoTa"), appliesTo: t("apDungMoiKhach") },
  };
  return <WorkingLinkBoard data={data} api={api} columnApi={columnApi} copy={copy} addRequest={addRequest} showAddButton={false} />;
}
