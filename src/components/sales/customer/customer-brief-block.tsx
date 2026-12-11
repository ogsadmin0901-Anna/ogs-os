"use client";

// Khối "Brief khách hàng" (OGS-134) — trên cùng tab Tổng quan của hồ sơ khách.
//  - Dòng "Cập nhật lần cuối: [người] · [giờ]" dưới tiêu đề (ẩn khi chưa có bản nào).
//  - Trống: gợi ý 6 mục + nút "Dùng mẫu" (chèn 6 tiêu đề vào khung soạn); Notes cũ có chữ → nút "Chuyển Notes vào Brief" (chỉ chép vào khung
//    soạn, chưa lưu, Notes giữ nguyên).
//  - Lưu gửi kèm mã bản đang sửa: không đổi → "Không có thay đổi"; có bản mới hơn → "Brief vừa được X cập nhật — tải lại" (không ghi đè).
//  - Lịch sử: hộp thoại danh sách bản + so với bản hiện tại + khôi phục (customer-brief-history.tsx).
//  - Không có quyền sửa: chỉ xem (không có nút Sửa / Lưu / Khôi phục) — server kiểm lại (src/actions/crm-customer-brief.ts).
//  - Trình soạn: rich-text-editor KHÔNG truyền `upload` → không tải ảnh / tệp. Mobile: thanh Lưu dính đáy màn hình khi đang soạn.

import { useState } from "react";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import {
  getCustomerBrief,
  saveCustomerBrief,
  type CustomerBriefData,
  type CustomerBriefSaveResult,
  type CustomerBriefView,
} from "@/actions/crm-customer-brief";
import { RichTextEditor } from "@/components/rich-text-editor";
import { CustomerBriefHistory } from "@/components/sales/customer/customer-brief-history";
import { formatVnDateTime } from "@/components/sales/customer/customer-format";
import { Icon } from "@/components/sales/customer/customer-icons";
import { BTN_OUTLINE, BTN_SOLID, CARD } from "@/components/sales/customer/customer-styles";
import { actionErrorMessage } from "@/lib/action-error";
import { briefTemplateHtml, isBriefEmpty, notesToHtml } from "@/lib/crm/customer-brief-html";
import { cn } from "@/lib/utils";

const TEMPLATE_KEYS = ["boiCanh", "mucTieu", "phamVi", "kenh", "nganSach", "dauMoi"] as const;

export function CustomerBriefBlock({ customerId, initial }: { customerId: string; initial: CustomerBriefData }) {
  const t = useTranslations("components.sales.customer.customerBriefBlock");
  const [brief, setBrief] = useState<CustomerBriefView | null>(initial.brief);
  const [notes, setNotes] = useState(initial.notes);
  const [canEdit, setCanEdit] = useState(initial.canEdit);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Có bản mới hơn khi lưu — tên người vừa cập nhật. */
  const [conflict, setConflict] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const empty = isBriefEmpty(brief?.content);
  const templateHeadings = TEMPLATE_KEYS.map((k) => t(`mau.${k}`));
  const hasNotes = notes.trim().length > 0;

  function startEdit(content: string) {
    setDraft(content);
    setError(null);
    setConflict(null);
    setEditing(true);
  }

  function cancelEdit() {
    setEditing(false);
    setError(null);
    setConflict(null);
  }

  /** Kết quả lưu / khôi phục. true = đã tạo bản mới. */
  function applyResult(result: CustomerBriefSaveResult, savedMessage: (no: number) => string): boolean {
    if (result.status === "unchanged") {
      toast.info(t("khongCoThayDoi"));
      return false;
    }
    if (result.status === "conflict") {
      setConflict(result.brief?.updatedBy?.name || t("nguoiKhac"));
      return false;
    }
    setBrief(result.brief);
    setConflict(null);
    setEditing(false);
    toast.success(savedMessage(result.brief.versionNo ?? 0));
    return true;
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const result = await saveCustomerBrief(customerId, { content: draft, baseVersionId: brief?.versionId ?? null });
      applyResult(result, (no) => t("daLuu", { no }));
    } catch (err) {
      setError(actionErrorMessage(err, t("chuaLuuDuoc")));
    } finally {
      setSaving(false);
    }
  }

  /** "Tải lại" sau cảnh báo bản mới hơn: lấy bản mới nhất, thoát chế độ soạn (không ghi đè). */
  async function reload() {
    setReloading(true);
    try {
      const data = await getCustomerBrief(customerId);
      setBrief(data.brief);
      setNotes(data.notes);
      setCanEdit(data.canEdit);
      setConflict(null);
      setEditing(false);
      setError(null);
    } catch (err) {
      setError(actionErrorMessage(err, t("chuaTaiLaiDuoc")));
    } finally {
      setReloading(false);
    }
  }

  const draftEmpty = isBriefEmpty(draft);

  return (
    <section className={`${CARD} min-w-0 p-4 xl:col-span-2`} aria-label={t("tieuDe")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="inline-flex items-center gap-2 text-[13px] font-semibold text-slate-800">
            <Icon name="note" size={14} className="text-slate-500" />
            {t("tieuDe")}
            {!canEdit && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-500">{t("chiXem")}</span>}
          </h2>
          {brief?.versionId && (
            <p className="mt-0.5 text-[12px] text-slate-500">
              {t("capNhatLanCuoi", { name: brief.updatedBy?.name || t("khongRo"), time: formatVnDateTime(brief.updatedAt) })}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {brief?.versionId && (
            <button type="button" className={cn(BTN_OUTLINE, "h-8 px-2.5 text-[12px]")} onClick={() => setHistoryOpen(true)}>
              <Icon name="history" size={13} />
              {t("lichSu")}
            </button>
          )}
          {canEdit && !editing && !empty && (
            <button type="button" className={cn(BTN_OUTLINE, "h-8 px-2.5 text-[12px]")} onClick={() => startEdit(brief?.content ?? "")}>
              <Icon name="pencil" size={13} />
              {t("sua")}
            </button>
          )}
        </div>
      </div>

      {conflict && (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
          <span className="min-w-0 flex-1">{t("xungDot", { name: conflict })}</span>
          <button type="button" className={cn(BTN_OUTLINE, "h-7 px-2.5 text-[12px]")} onClick={reload} disabled={reloading}>
            {reloading && <LoaderCircle size={13} className="animate-spin" aria-hidden />}
            {t("taiLai")}
          </button>
        </div>
      )}

      {editing ? (
        <div className="mt-3">
          {draftEmpty && (
            <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[12px] text-slate-600">
              <span>{t("goiYMuc", { list: templateHeadings.join(" · ") })}</span>
              <button type="button" className={cn(BTN_OUTLINE, "h-7 px-2.5 text-[12px]")} onClick={() => setDraft(briefTemplateHtml(templateHeadings))}>
                {t("dungMau")}
              </button>
              {empty && hasNotes && (
                <button type="button" className={cn(BTN_OUTLINE, "h-7 px-2.5 text-[12px]")} onClick={() => setDraft(notesToHtml(notes))}>
                  {t("chuyenNotes")}
                </button>
              )}
            </div>
          )}
          <RichTextEditor value={draft} onChange={setDraft} placeholder={t("placeholder")} autoFocus />
          {error && (
            <p role="alert" className="mt-2 text-[12px] text-red-700">
              {error}
            </p>
          )}
          {/* Mobile: thanh Lưu dính đáy màn hình khi brief dài. */}
          <div className="sticky bottom-0 z-10 -mx-4 mt-3 flex items-center justify-end gap-2 border-t border-slate-100 bg-white/95 px-4 py-2.5 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:pb-0 sm:backdrop-blur-none">
            <button type="button" className={BTN_OUTLINE} onClick={cancelEdit} disabled={saving}>
              {t("huy")}
            </button>
            <button type="button" className={cn(BTN_SOLID, "min-w-[88px]")} onClick={save} disabled={saving}>
              {saving && <LoaderCircle size={14} className="animate-spin" aria-hidden />}
              {saving ? t("dangLuu") : t("luu")}
            </button>
          </div>
        </div>
      ) : empty ? (
        <div className="mt-3 rounded-lg border border-dashed border-slate-300 bg-slate-50/60 px-4 py-4">
          <p className="text-[13px] font-medium text-slate-700">{t("chuaCoBrief")}</p>
          <p className="mt-1 text-[12px] text-slate-500">{t("goiYMuc", { list: templateHeadings.join(" · ") })}</p>
          {canEdit && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={BTN_SOLID} onClick={() => startEdit(briefTemplateHtml(templateHeadings))}>
                {t("dungMau")}
              </button>
              {hasNotes && (
                <button type="button" className={BTN_OUTLINE} onClick={() => startEdit(notesToHtml(notes))}>
                  {t("chuyenNotes")}
                </button>
              )}
              <button type="button" className={BTN_OUTLINE} onClick={() => startEdit("")}>
                {t("vietTuDau")}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-3 min-w-0 overflow-x-auto">
          <RichTextEditor value={brief?.content ?? ""} readOnly />
        </div>
      )}

      {historyOpen && brief?.versionId && (
        <CustomerBriefHistory
          customerId={customerId}
          current={brief}
          canEdit={canEdit}
          onClose={() => setHistoryOpen(false)}
          onResult={(result) => {
            const created = applyResult(result, (no) => t("daKhoiPhuc", { no }));
            if (created || result.status === "conflict") setHistoryOpen(false);
          }}
        />
      )}
    </section>
  );
}
