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
import { uploadEntityFile } from "@/lib/upload-client";
import { CONTRACT_TYPES, type ContractTypeValue } from "@/lib/hr/hr-model";
import type { ContractView } from "@/lib/hr/queries";
import { useTranslations } from "next-intl";
import { useFormat } from "@/components/i18n/use-format";

// Tab "Hợp đồng & tài liệu" của hồ sơ NV (OGS-13). Xem: hr.manage + chính chủ; thêm / sửa / xoá / tải file: chỉ hr.manage.
// File mở qua /api/hr/contracts/<id>/file (server kiểm quyền rồi mới cho tải).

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
  const tlLibText = useTranslations("common.libText");
  const tlContractType = useTranslations("common.contractType");
  const tr = useTranslations("components.hr.contractsTab");
  const fmt = useFormat();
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
      setError(tr("nhapNgayBatDau"));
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
          toast.error(tr("daLuuHopDongNhung", { value: actionErrorMessage(err, tlLibText("UPLOAD_FAILED_MESSAGE")) }));
        }
      }
      toast.success(tr("daLuuHopDong"));
      setDraft(null);
      router.refresh();
    } catch (err) {
      setError(actionErrorMessage(err, tr("khongLuuDuocHopDong")));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await deleteContract(deleting.id);
      toast.success(tr("daXoaHopDong"));
      setDeleting(null);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, tr("khongXoaDuocHopDong")));
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-slate-200/70 bg-white p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h3 className="text-[13px] font-semibold text-slate-900">{tr("hopDongTaiLieu")}</h3>
          <p className="text-[12px] text-slate-500">{tr("loaiHopDongHienTai")}</p>
        </div>
        {canManage && (
          <Button size="sm" onClick={() => {
              setError(null);
              setDraft(emptyDraft());
            }}>
            <Plus className="size-3.5" aria-hidden /> {tr("themHopDong")}
          </Button>
        )}
      </div>

      {contracts.length === 0 ? (
        <div className="flex flex-col items-center gap-1 py-8 text-center">
          <FileText className="size-7 text-slate-300" aria-hidden />
          <p className="text-[13px] text-slate-500">{tr("chuaCoHopDongNao")}</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-[13px]">
            <thead>
              <tr className="border-b border-slate-100 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-2 pr-3">{tr("loai")}</th>
                <th className="py-2 pr-3">{tr("soHD")}</th>
                <th className="py-2 pr-3">{tr("batDau")}</th>
                <th className="py-2 pr-3">{tr("ketThuc")}</th>
                <th className="py-2 pr-3">{tr("ghiChu")}</th>
                <th className="py-2 pr-3">{tr("file")}</th>
                {canManage && <th className="py-2" aria-label={tr("thaoTac")} />}
              </tr>
            </thead>
            <tbody>
              {contracts.map((c) => (
                <tr key={c.id} className="border-b border-slate-50 align-top last:border-0">
                  <td className="py-2 pr-3 font-medium text-slate-800">
                    {c.typeLabel}
                    {c.id === latestId && (
                      <span className="ml-1.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">{tr("hienTai")}</span>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-slate-700">{c.number ?? "—"}</td>
                  <td className="py-2 pr-3 text-slate-700">{fmt.date(c.startDate)}</td>
                  <td className="py-2 pr-3 text-slate-700">{c.endDate ? fmt.date(c.endDate) : tr("khongThoiHan")}</td>
                  <td className="max-w-[220px] py-2 pr-3 text-slate-600">{c.note ?? "—"}</td>
                  <td className="py-2 pr-3">
                    {c.hasFile ? (
                      <a
                        href={`/api/hr/contracts/${c.id}/file`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                      >
                        <Paperclip className="size-3.5" aria-hidden /> {c.fileName ?? tr("taiFile")}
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
                        aria-label={tr("suaHopDong")}
                      >
                        <Pencil className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleting(c)}
                        className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        aria-label={tr("xoaHopDong")}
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
        title={draft?.id ? tr("suaHopDong") : tr("themHopDong")}
        onClose={() => setDraft(null)}
        busy={saving}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setDraft(null)} disabled={saving}>
              {tr("huy")}
            </Button>
            <Button size="sm" onClick={handleSave} disabled={saving}>
              {saving ? tr("dangLuu") : tr("luu")}
            </Button>
          </>
        }
      >
        {draft && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tr("loaiHopDong")} required>
              <CustomSelect
                value={draft.type}
                onChange={(v) => setDraft({ ...draft, type: v as ContractTypeValue })}
                options={CONTRACT_TYPES.map((t) => ({ value: t, label: tlContractType(t) }))}
                aria-label={tr("loaiHopDong")}
              />
            </Field>
            <Field label={tr("soHopDong")} htmlFor="contract-number">
              <input id="contract-number" className={inputClass} value={draft.number} maxLength={60} onChange={(e) => setDraft({ ...draft, number: e.target.value })} />
            </Field>
            <Field label={tr("ngayBatDau")} required htmlFor="contract-start">
              <input id="contract-start" type="date" className={inputClass} value={draft.startDate} onChange={(e) => setDraft({ ...draft, startDate: e.target.value })} />
            </Field>
            <Field label={tr("ngayKetThuc")} htmlFor="contract-end" hint={tr("deTrongNeuKhongThoi")}>
              <input id="contract-end" type="date" className={inputClass} value={draft.endDate} onChange={(e) => setDraft({ ...draft, endDate: e.target.value })} />
            </Field>
            <Field label={tr("ghiChu")} htmlFor="contract-note" className="sm:col-span-2">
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
              label={tr("fileDinhKem")}
              htmlFor="contract-file"
              className="sm:col-span-2"
              hint={draft.currentFileName ? tr("fileHienTaiChonFile", { currentFileName: draft.currentFileName }) : tr("pDFAnhScanWordExcel")}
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
        title={tr("xoaHopDong2")}
        description={deleting ? tr("vaFileDinhKemSe", { typeLabel: deleting.typeLabel, value: deleting.number ? tr("so", { number: deleting.number }) : "" }) : ""}
        confirmLabel={tr("xoa")}
        cancelLabel={tr("huy")}
        variant="danger"
        busy={deleteBusy}
        busyLabel={tr("dangXoa")}
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />
    </section>
  );
}
