"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FileText, Paperclip, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CustomSelect } from "@/components/custom-select";
import { Field, HrModal, inputClass } from "@/components/hr/hr-ui";
import { deleteContract, saveContract } from "@/actions/hr-employees";
import { actionErrorMessage } from "@/lib/action-error";
import { uploadEntityFile, UPLOAD_FAILED_MESSAGE } from "@/lib/upload-client";
import { CONTRACT_TYPE_LABEL, CONTRACT_TYPES, formatDay, parseYmd, type ContractTypeValue } from "@/lib/hr/hr-model";
import type { ContractView } from "@/lib/hr/queries";

// Tab "Hợp đồng & tài liệu" của hồ sơ NV (OGS-13). Xem: hr.manage + chính chủ; thêm / sửa / xoá / tải file: chỉ hr.manage.
// File mở qua /api/hr/contracts/<id>/file (server kiểm quyền rồi mới cho tải).

const day = (ymd: string | null) => (ymd ? formatDay(parseYmd(ymd)) : "—");
const ACCEPT = ".pdf,.png,.jpg,.jpeg,.webp,.gif,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip";

interface Draft {
  id: string | null;
  type: ContractTypeValue;
  number: string;
  startDate: string;
  endDate: string;
  note: string;
  file: File | null;
  currentFileName: string | null;
}

const emptyDraft = (): Draft => ({
  id: null,
  type: "OFFICIAL",
  number: "",
  startDate: "",
  endDate: "",
  note: "",
  file: null,
  currentFileName: null,
});

export function ContractsTab({
  employeeId,
  contracts,
  canManage,
}: {
  employeeId: string;
  contracts: ContractView[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<ContractView | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const latestId = contracts[0]?.id ?? null;

  function openEdit(c: ContractView) {
    setError(null);
    setDraft({
      id: c.id,
      type: c.type,
      number: c.number ?? "",
      startDate: c.startDate,
      endDate: c.endDate ?? "",
      note: c.note ?? "",
      file: null,
      currentFileName: c.fileName,
    });
  }

  async function handleSave() {
    if (!draft) return;
    if (!draft.startDate) {
      setError("Nhập ngày bắt đầu");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const { id } = await saveContract({
        id: draft.id,
        employeeId,
        type: draft.type,
        number: draft.number,
        startDate: draft.startDate,
        endDate: draft.endDate,
        note: draft.note,
      });
      if (draft.file) {
        try {
          await uploadEntityFile("hrContract", id, draft.file);
        } catch (err) {
          toast.error(`Đã lưu hợp đồng nhưng chưa tải được file: ${actionErrorMessage(err, UPLOAD_FAILED_MESSAGE)}`);
        }
      }
      toast.success("Đã lưu hợp đồng");
      setDraft(null);
      router.refresh();
    } catch (err) {
      setError(actionErrorMessage(err, "Không lưu được hợp đồng"));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await deleteContract(deleting.id);
      toast.success("Đã xoá hợp đồng");
      setDeleting(null);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không xoá được hợp đồng"));
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-slate-200/70 bg-white p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h3 className="text-[13px] font-semibold text-slate-900">Hợp đồng & tài liệu</h3>
          <p className="text-[12px] text-slate-500">Loại hợp đồng hiện tại = hợp đồng có ngày bắt đầu mới nhất.</p>
        </div>
        {canManage && (
          <Button size="sm" onClick={() => {
              setError(null);
              setDraft(emptyDraft());
            }}>
            <Plus className="size-3.5" aria-hidden /> Thêm hợp đồng
          </Button>
        )}
      </div>

      {contracts.length === 0 ? (
        <div className="flex flex-col items-center gap-1 py-8 text-center">
          <FileText className="size-7 text-slate-300" aria-hidden />
          <p className="text-[13px] text-slate-500">Chưa có hợp đồng nào</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-[13px]">
            <thead>
              <tr className="border-b border-slate-100 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-2 pr-3">Loại</th>
                <th className="py-2 pr-3">Số HĐ</th>
                <th className="py-2 pr-3">Bắt đầu</th>
                <th className="py-2 pr-3">Kết thúc</th>
                <th className="py-2 pr-3">Ghi chú</th>
                <th className="py-2 pr-3">File</th>
                {canManage && <th className="py-2" aria-label="Thao tác" />}
              </tr>
            </thead>
            <tbody>
              {contracts.map((c) => (
                <tr key={c.id} className="border-b border-slate-50 align-top last:border-0">
                  <td className="py-2 pr-3 font-medium text-slate-800">
                    {c.typeLabel}
                    {c.id === latestId && (
                      <span className="ml-1.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">Hiện tại</span>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-slate-700">{c.number ?? "—"}</td>
                  <td className="py-2 pr-3 text-slate-700">{day(c.startDate)}</td>
                  <td className="py-2 pr-3 text-slate-700">{c.endDate ? day(c.endDate) : "Không thời hạn"}</td>
                  <td className="max-w-[220px] py-2 pr-3 text-slate-600">{c.note ?? "—"}</td>
                  <td className="py-2 pr-3">
                    {c.hasFile ? (
                      <a
                        href={`/api/hr/contracts/${c.id}/file`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                      >
                        <Paperclip className="size-3.5" aria-hidden /> {c.fileName ?? "Tải file"}
                      </a>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  {canManage && (
                    <td className="whitespace-nowrap py-1.5 text-right">
                      <button
                        type="button"
                        onClick={() => openEdit(c)}
                        className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        aria-label="Sửa hợp đồng"
                      >
                        <Pencil className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleting(c)}
                        className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        aria-label="Xoá hợp đồng"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <HrModal
        open={!!draft}
        title={draft?.id ? "Sửa hợp đồng" : "Thêm hợp đồng"}
        onClose={() => setDraft(null)}
        busy={saving}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setDraft(null)} disabled={saving}>
              Huỷ
            </Button>
            <Button size="sm" onClick={handleSave} disabled={saving}>
              {saving ? "Đang lưu…" : "Lưu"}
            </Button>
          </>
        }
      >
        {draft && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Loại hợp đồng" required>
              <CustomSelect
                value={draft.type}
                onChange={(v) => setDraft({ ...draft, type: v as ContractTypeValue })}
                options={CONTRACT_TYPES.map((t) => ({ value: t, label: CONTRACT_TYPE_LABEL[t] }))}
                aria-label="Loại hợp đồng"
              />
            </Field>
            <Field label="Số hợp đồng" htmlFor="contract-number">
              <input id="contract-number" className={inputClass} value={draft.number} maxLength={60} onChange={(e) => setDraft({ ...draft, number: e.target.value })} />
            </Field>
            <Field label="Ngày bắt đầu" required htmlFor="contract-start">
              <input id="contract-start" type="date" className={inputClass} value={draft.startDate} onChange={(e) => setDraft({ ...draft, startDate: e.target.value })} />
            </Field>
            <Field label="Ngày kết thúc" htmlFor="contract-end" hint="Để trống nếu không thời hạn">
              <input id="contract-end" type="date" className={inputClass} value={draft.endDate} onChange={(e) => setDraft({ ...draft, endDate: e.target.value })} />
            </Field>
            <Field label="Ghi chú" htmlFor="contract-note" className="sm:col-span-2">
              <textarea
                id="contract-note"
                rows={2}
                maxLength={1000}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                value={draft.note}
                onChange={(e) => setDraft({ ...draft, note: e.target.value })}
              />
            </Field>
            <Field
              label="File đính kèm"
              htmlFor="contract-file"
              className="sm:col-span-2"
              hint={draft.currentFileName ? `File hiện tại: ${draft.currentFileName} — chọn file mới để thay` : "PDF, ảnh scan, Word, Excel… tối đa theo giới hạn tải lên"}
            >
              <input
                id="contract-file"
                type="file"
                accept={ACCEPT}
                onChange={(e) => setDraft({ ...draft, file: e.target.files?.[0] ?? null })}
                className="block w-full text-[13px] text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-[12px] file:font-medium file:text-slate-700 hover:file:bg-slate-200"
              />
            </Field>
            {error && (
              <p className="text-[12px] text-red-600 sm:col-span-2" role="alert">
                {error}
              </p>
            )}
          </div>
        )}
      </HrModal>

      <ConfirmDialog
        open={!!deleting}
        title="Xoá hợp đồng?"
        description={deleting ? `${deleting.typeLabel}${deleting.number ? ` số ${deleting.number}` : ""} và file đính kèm sẽ bị xoá. Lịch sử vẫn ghi lại.` : ""}
        confirmLabel="Xoá"
        cancelLabel="Huỷ"
        variant="danger"
        busy={deleteBusy}
        busyLabel="Đang xoá…"
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />
    </section>
  );
}
