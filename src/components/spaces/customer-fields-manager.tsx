"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createCustomField, updateCustomField, deleteCustomField } from "@/actions/custom-fields";
import { CustomSelect } from "@/components/custom-select";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

const FIELD_TYPES = (tr: Translate) => ([
  { value: "TEXT", label: tr("text"), desc: tr("singleLineText") },
  { value: "TEXTAREA", label: tr("textArea"), desc: tr("multiLineText") },
  { value: "NUMBER", label: tr("number"), desc: tr("numericValue") },
  { value: "DATE", label: tr("date"), desc: tr("datePicker") },
  { value: "SELECT", label: tr("select"), desc: tr("singleSelectFromOptions") },
  { value: "CHECKBOX", label: tr("checkbox"), desc: tr("booleanToggle") },
  { value: "URL", label: "URL", desc: tr("uRLLink") },
]);
const FIELD_TYPE_OPTIONS = (tr: Translate) => (FIELD_TYPES(tr).map((t) => ({ value: t.value, label: `${t.label} — ${t.desc}` })));

// System fields that exist on every customer
const SYSTEM_FIELDS = (tr: Translate) => ([
  { key: "name", name: tr("sys.name"), type: tr("text"), description: tr("customerFullNameOrCompany"), required: true },
  { key: "email", name: tr("sys.email"), type: tr("text"), description: tr("primaryEmailAddress"), required: false },
  { key: "phone", name: tr("sys.phone"), type: tr("text"), description: tr("primaryPhoneNumber"), required: false },
  { key: "company", name: tr("sys.company"), type: tr("text"), description: tr("companyName"), required: false },
  { key: "address", name: tr("sys.address"), type: tr("textArea"), description: tr("physicalAddress"), required: false },
  { key: "tags", name: tr("sys.tags"), type: tr("text"), description: tr("commaSeparatedTags"), required: false },
  { key: "owner", name: tr("sys.owner"), type: tr("user"), description: tr("personResponsibleForThisCustomer"), required: false },
  { key: "notes", name: tr("sys.notes"), type: tr("textArea"), description: tr("freeFormNotes"), required: false },
  { key: "created", name: tr("sys.created"), type: tr("date"), description: tr("dateCreated"), required: false },
]);

interface CustomField {
  id: string; name: string; description: string | null; type: string;
  options: string | null; required: boolean; sortOrder: number;
}

/** `canManage` = "space.manage" (server: requireSpaceManager) — thiếu quyền: chỉ xem, không thêm / sửa / xoá trường. */
export function CustomerFieldsManager({ fields, spaceId, canManage }: { fields: CustomField[]; spaceId: string; canManage: boolean }) {
  const tr = useTranslations("components.spaces.customerFieldsManager");
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [type, setType] = useState("TEXT");
  const [description, setDescription] = useState("");
  const [required, setRequired] = useState(false);
  const [options, setOptions] = useState("");

  function resetForm() {
    setName(""); setType("TEXT"); setDescription(""); setRequired(false); setOptions("");
  }

  function startEdit(field: CustomField) {
    setEditingId(field.id);
    setName(field.name);
    setType(field.type);
    setDescription(field.description ?? "");
    setRequired(field.required);
    setOptions(field.options ? JSON.parse(field.options).join(", ") : "");
    setAdding(false);
  }

  async function handleSave() {
    if (!name.trim()) { toast.error(tr("fieldNameIsRequired")); return; }
    const opts = (type === "SELECT" || type === "MULTI_SELECT")
      ? options.split(",").map((o) => o.trim()).filter(Boolean) : undefined;

    try {
      if (editingId) {
        await updateCustomField(editingId, { name: name.trim(), type, description: description.trim() || undefined, options: opts, required });
        toast.success(tr("fieldUpdated"));
      } else {
        await createCustomField({ spaceId, name: name.trim(), type, entity: "customer", description: description.trim() || undefined, options: opts, required });
        toast.success(tr("fieldCreated"));
      }
      setAdding(false); setEditingId(null); resetForm(); router.refresh();
    } catch { toast.error(tr("failed")); }
  }

  async function handleDelete(id: string, fieldName: string) {
    if (!confirm(tr("deleteFieldAllValuesWill", { fieldName }))) return;
    try { await deleteCustomField(id); toast.success(tr("deleted")); router.refresh(); }
    catch { toast.error(tr("failed")); }
  }

  const isEditing = adding || editingId;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-end">
        {!canManage && <span className="text-[12px] text-slate-500">{tr("chiXemCanQuyenQuan")}</span>}
        {canManage && <button onClick={() => { resetForm(); setAdding(true); setEditingId(null); }}
          className="flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
          {tr("addField")}
        </button>}
      </div>

      {/* Add/Edit form */}
      {isEditing && canManage && (
        <div className="rounded-lg border border-blue-200 bg-blue-50/30 p-4 space-y-3">
          <h4 className="text-[13px] font-semibold text-slate-800">{editingId ? tr("editField") : tr("newCustomerField")}</h4>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-medium text-slate-500 uppercase">{tr("name")}</label>
              <input value={name} onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400"
                placeholder={tr("eGProvinceDoanhThu")} />
            </div>
            <div>
              <label className="text-[11px] font-medium text-slate-500 uppercase">{tr("type")}</label>
              <div className="mt-1">
                <CustomSelect size="sm" value={type} onChange={setType} options={FIELD_TYPE_OPTIONS(tr)} aria-label={tr("fieldType")} />
              </div>
            </div>
          </div>
          <div>
            <label className="text-[11px] font-medium text-slate-500 uppercase">{tr("description")}</label>
            <input value={description} onChange={(e) => setDescription(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400"
              placeholder={tr("optionalDescription")} />
          </div>
          {type === "SELECT" && (
            <div>
              <label className="text-[11px] font-medium text-slate-500 uppercase">{tr("optionsCommaSeparated")}</label>
              <input value={options} onChange={(e) => setOptions(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400"
                placeholder={tr("optionOptionOption")} />
            </div>
          )}
          <label className="flex items-center gap-2 text-[12px] text-slate-700">
            <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600" />
            {tr("requiredField")}
          </label>
          <div className="flex items-center gap-2 pt-1">
            <button onClick={handleSave}
              className="rounded-md bg-blue-600 px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700">
              {editingId ? tr("saveChanges") : tr("createField")}
            </button>
            <button onClick={() => { setAdding(false); setEditingId(null); resetForm(); }}
              className="rounded-md border border-slate-200 px-4 py-1.5 text-[12px] font-medium text-slate-600 hover:bg-slate-50">{tr("cancel")}</button>
          </div>
        </div>
      )}

      <span className="text-[12px] text-slate-400">
        {tr("fieldsSystemCustom", { value: SYSTEM_FIELDS(tr).length + fields.length, length: SYSTEM_FIELDS(tr).length, length2: fields.length })}
      </span>

      {/* Fields list */}
      <div className="rounded-lg border border-slate-200 bg-white">
        <table className="w-full">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80">
              <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide">{tr("name")}</th>
              <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide">{tr("type")}</th>
              <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide">{tr("description")}</th>
              <th className="px-4 py-2.5 text-center text-[11px] font-semibold text-slate-500 uppercase tracking-wide">{tr("required")}</th>
              <th className="px-4 py-2.5 text-right text-[11px] font-semibold text-slate-500 uppercase tracking-wide">{tr("actions")}</th>
            </tr>
          </thead>
          <tbody>
            {/* System fields */}
            {SYSTEM_FIELDS(tr).map((sf) => (
              <tr key={`sys-${sf.key}`} className="border-b border-slate-100 hover:bg-slate-50/50">
                <td className="px-4 py-2.5">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[13px] font-medium text-slate-800">{sf.name}</span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-400 uppercase">{tr("system")}</span>
                  </div>
                </td>
                <td className="px-4 py-2.5 text-[12px] text-slate-600">{sf.type}</td>
                <td className="px-4 py-2.5 text-[12px] text-slate-500">{sf.description}</td>
                <td className="px-4 py-2.5 text-center">
                  {sf.required && <span className="text-blue-600 text-[12px] font-bold">{tr("required")}</span>}
                </td>
                <td className="px-4 py-2.5">
                  <div className="flex items-center justify-end">
                    <span className="rounded bg-slate-50 px-2 py-0.5 text-[10px] text-slate-400">{tr("locked")}</span>
                  </div>
                </td>
              </tr>
            ))}

            {/* Custom fields */}
            {fields.map((field) => {
              const ft = FIELD_TYPES(tr).find((t) => t.value === field.type);
              return (
                <tr key={field.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/50 transition-colors">
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[13px] font-medium text-slate-800">{field.name}</span>
                      <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[9px] font-bold text-indigo-500 uppercase">{tr("custom")}</span>
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-[12px] text-slate-600">{ft?.label ?? field.type}</td>
                  <td className="px-4 py-2.5 text-[12px] text-slate-500">{field.description || "—"}</td>
                  <td className="px-4 py-2.5 text-center">
                    {field.required && <span className="text-blue-600 text-[12px] font-bold">{tr("required")}</span>}
                  </td>
                  <td className="px-4 py-2.5">
                    {canManage && <div className="flex items-center justify-end gap-1">
                      <button onClick={() => startEdit(field)} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" title={tr("edit")}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4L16.5 3.5z" /></svg>
                      </button>
                      <button onClick={() => handleDelete(field.id, field.name)} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-500" title={tr("delete")}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2" /></svg>
                      </button>
                    </div>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
