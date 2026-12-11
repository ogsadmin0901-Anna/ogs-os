"use client";

// Hộp thoại "Lịch sử brief" (OGS-134): danh sách bản (số bản, người lưu, giờ) — chọn 1 bản để so với bản hiện tại trên chữ thuần theo đoạn
// (customer-brief-diff.ts: chữ thêm tô xanh, chữ bớt gạch đỏ) — nút "Khôi phục bản này" (chỉ người sửa được khách; server kiểm lại).
// Khôi phục = lưu nội dung bản cũ thành bản mới; kết quả (đã lưu / không đổi / có bản mới hơn) trả về khối Brief qua onResult.

import { useCallback, useEffect, useMemo, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  getCustomerBriefVersion,
  listCustomerBriefVersions,
  restoreCustomerBriefVersion,
  type CustomerBriefSaveResult,
  type CustomerBriefVersionDetail,
  type CustomerBriefVersionItem,
  type CustomerBriefView,
} from "@/actions/crm-customer-brief";
import { formatVnDateTime } from "@/components/sales/customer/customer-format";
import { DialogShell } from "@/components/sales/customer/customer-linked-work-dialogs";
import { BTN_OUTLINE, BTN_SOLID, FOCUS_RING } from "@/components/sales/customer/customer-styles";
import { actionErrorMessage } from "@/lib/action-error";
import { diffParagraphs, isSameDiff, type DiffBlock } from "@/lib/crm/customer-brief-diff";
import { htmlToParagraphs } from "@/lib/crm/customer-brief-html";
import { cn } from "@/lib/utils";

type Load<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ok"; value: T };

export function CustomerBriefHistory({
  customerId,
  current,
  canEdit,
  onClose,
  onResult,
}: {
  customerId: string;
  current: CustomerBriefView;
  canEdit: boolean;
  onClose: () => void;
  onResult: (result: CustomerBriefSaveResult) => void;
}) {
  const t = useTranslations("components.sales.customer.customerBriefHistory");
  const [versions, setVersions] = useState<Load<CustomerBriefVersionItem[]>>({ state: "loading" });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Load<CustomerBriefVersionDetail> | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const loadVersions = useCallback(async () => {
    setVersions({ state: "loading" });
    try {
      const list = await listCustomerBriefVersions(customerId);
      setVersions({ state: "ok", value: list });
      // Chọn sẵn bản cũ gần nhất (khác bản hiện tại) để thấy ngay phần so sánh.
      setSelectedId((prev) => prev ?? list.find((v) => !v.current)?.id ?? list[0]?.id ?? null);
    } catch (err) {
      setVersions({ state: "error", message: actionErrorMessage(err, t("loiTai")) });
    }
  }, [customerId, t]);

  useEffect(() => {
    void loadVersions();
  }, [loadVersions]);

  const loadDetail = useCallback(
    async (id: string) => {
      setDetail({ state: "loading" });
      try {
        setDetail({ state: "ok", value: await getCustomerBriefVersion(customerId, id) });
      } catch (err) {
        setDetail({ state: "error", message: actionErrorMessage(err, t("loiTai")) });
      }
    },
    [customerId, t],
  );

  useEffect(() => {
    setRestoreError(null);
    if (selectedId) void loadDetail(selectedId);
    else setDetail(null);
  }, [selectedId, loadDetail]);

  const selected = versions.state === "ok" ? (versions.value.find((v) => v.id === selectedId) ?? null) : null;
  const blocks = useMemo<DiffBlock[] | null>(
    () => (detail?.state === "ok" ? diffParagraphs(htmlToParagraphs(detail.value.content), htmlToParagraphs(current.content)) : null),
    [detail, current.content],
  );

  async function restore() {
    if (!selected) return;
    setRestoring(true);
    setRestoreError(null);
    try {
      onResult(await restoreCustomerBriefVersion(customerId, { versionId: selected.id, baseVersionId: current.versionId }));
    } catch (err) {
      setRestoreError(actionErrorMessage(err, t("chuaKhoiPhucDuoc")));
    } finally {
      setRestoring(false);
    }
  }

  const isCurrent = !!selected && selected.id === current.versionId;

  return (
    <DialogShell
      title={t("tieuDe")}
      onClose={onClose}
      busy={restoring}
      wide
      footer={
        selected && canEdit && !isCurrent ? (
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            {restoreError && (
              <span role="alert" className="mr-auto text-[12px] text-red-700">
                {restoreError}
              </span>
            )}
            <button type="button" className={BTN_OUTLINE} onClick={onClose} disabled={restoring}>
              {t("dong")}
            </button>
            <button type="button" className={BTN_SOLID} onClick={restore} disabled={restoring || detail?.state !== "ok"}>
              {restoring && <LoaderCircle size={14} className="animate-spin" aria-hidden />}
              {restoring ? t("dangKhoiPhuc") : t("khoiPhuc")}
            </button>
          </div>
        ) : undefined
      }
    >
      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
        <div className="max-h-44 shrink-0 overflow-y-auto border-b border-slate-100 sm:max-h-[60vh] sm:w-56 sm:border-b-0 sm:border-r">
          {versions.state === "loading" ? (
            <p className="flex items-center gap-2 px-4 py-4 text-[12px] text-slate-500">
              <LoaderCircle size={14} className="animate-spin" aria-hidden />
              {t("dangTai")}
            </p>
          ) : versions.state === "error" ? (
            <div className="space-y-2 px-4 py-4 text-[12px]">
              <p role="alert" className="text-red-700">
                {versions.message}
              </p>
              <button type="button" className={cn(BTN_OUTLINE, "h-7 px-2.5 text-[12px]")} onClick={() => void loadVersions()}>
                {t("thuLai")}
              </button>
            </div>
          ) : versions.value.length === 0 ? (
            <p className="px-4 py-4 text-[12px] text-slate-500">{t("chuaCoBan")}</p>
          ) : (
            <ul className="py-1" aria-label={t("danhSachBan")}>
              {versions.value.map((v) => (
                <li key={v.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(v.id)}
                    aria-pressed={v.id === selectedId}
                    className={cn(
                      "flex w-full flex-col gap-0.5 px-4 py-2 text-left transition-colors hover:bg-slate-50",
                      v.id === selectedId && "bg-blue-50 hover:bg-blue-50",
                      FOCUS_RING,
                    )}
                  >
                    <span className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-800">
                      {t("ban", { no: v.versionNo })}
                      {v.current && <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">{t("hienTai")}</span>}
                    </span>
                    <span className="text-[12px] text-slate-600">{v.createdBy?.name || t("khongRo")}</span>
                    <span className="text-[11px] text-slate-500">{formatVnDateTime(v.createdAt)}</span>
                    {v.restoredFromVersionNo != null && <span className="text-[11px] text-slate-500">{t("khoiPhucTu", { no: v.restoredFromVersionNo })}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="min-h-[200px] min-w-0 flex-1 overflow-y-auto px-5 py-4 sm:max-h-[60vh]">
          {!selected ? (
            <p className="text-[12px] text-slate-500">{t("chonBan")}</p>
          ) : detail?.state === "loading" || !detail ? (
            <p className="flex items-center gap-2 text-[12px] text-slate-500">
              <LoaderCircle size={14} className="animate-spin" aria-hidden />
              {t("dangTai")}
            </p>
          ) : detail.state === "error" ? (
            <div className="space-y-2 text-[12px]">
              <p role="alert" className="text-red-700">
                {detail.message}
              </p>
              <button type="button" className={cn(BTN_OUTLINE, "h-7 px-2.5 text-[12px]")} onClick={() => void loadDetail(selected.id)}>
                {t("thuLai")}
              </button>
            </div>
          ) : (
            <>
              <h3 className="text-[13px] font-semibold text-slate-800">{isCurrent ? t("dayLaBanHienTai") : t("soSanhVoi", { no: selected.versionNo })}</h3>
              {!isCurrent && (
                <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
                  <span>
                    <span className="rounded bg-emerald-100 px-1 text-emerald-800">{t("mauThem")}</span> {t("chuThichThem")}
                  </span>
                  <span>
                    <span className="rounded bg-red-50 px-1 text-red-700 line-through">{t("mauBot")}</span> {t("chuThichBot", { no: selected.versionNo })}
                  </span>
                </p>
              )}
              {blocks && !isCurrent && isSameDiff(blocks) && <p className="mt-3 text-[12px] text-slate-600">{t("giongNhau")}</p>}
              <DiffView blocks={blocks ?? []} />
            </>
          )}
        </div>
      </div>
    </DialogShell>
  );
}

function DiffView({ blocks }: { blocks: DiffBlock[] }) {
  return (
    <div className="mt-3 space-y-1.5 text-[13px] leading-relaxed text-slate-800">
      {blocks.map((b, i) => (
        <p key={i} className={cn("whitespace-pre-wrap break-words", b.kind === "add" && "rounded bg-emerald-50", b.kind === "del" && "rounded bg-red-50/60")}>
          {b.segments.map((s, j) =>
            s.kind === "add" ? (
              <ins key={j} className="rounded bg-emerald-100 px-0.5 text-emerald-900 no-underline">
                {s.text}
              </ins>
            ) : s.kind === "del" ? (
              <del key={j} className="rounded bg-red-50 px-0.5 text-red-700 line-through decoration-red-500">
                {s.text}
              </del>
            ) : (
              <span key={j}>{s.text}</span>
            ),
          )}
        </p>
      ))}
    </div>
  );
}
