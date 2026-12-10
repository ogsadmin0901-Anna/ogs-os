"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import type { FeedbackPermissions } from "@/lib/feedback-space";
import { addFeedbackTheme, deleteFeedbackTheme, renameFeedbackTheme, saveFeedbackFieldSetting } from "@/actions/feedback";
import { ColumnIcon } from "./column-icon";
import { FIELD_TYPE_LABEL, STATUS, type ColumnDef } from "./feedback-view";
import { Portal } from "./portal";

/** Màu chấm theo mức điểm (dùng chung với bảng): thấp cam → cao xanh lá. */
export function dotColor(v: number) {
  if (v >= 5) return "bg-emerald-500";
  if (v === 4) return "bg-sky-500";
  if (v === 3) return "bg-amber-400";
  return "bg-orange-500";
}

interface Props {
  /** Space chứa bảng feedback — thao tác theme / mô tả field chạy theo space này. */
  spaceId: string;
  column: ColumnDef;
  description: string;
  /** Mô tả field: canConfigure ("space.manage"); theme: thêm = canEditOwn ("issue.edit_own"), đổi tên / xoá = canDelete. */
  permissions: FeedbackPermissions;
  onClose: () => void;
  onSaved: (key: string, text: string) => void;
  /** Cột Theme: danh sách theme + số feedback đang dùng mỗi theme. */
  themes?: string[];
  themeUsage?: Record<string, number>;
}

export function FieldSettings({ spaceId, column, description, permissions, onClose, onSaved, themes = [], themeUsage = {} }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(description);
  const [isSaving, startSaving] = useTransition();

  useEffect(() => {
    setEditing(false);
    setDraft(description);
  }, [column.key, description]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !editing && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing, onClose]);

  function save() {
    startSaving(async () => {
      try {
        await saveFeedbackFieldSetting(column.key, draft, spaceId);
        onSaved(column.key, draft.trim());
        setEditing(false);
        toast.success("Đã lưu mô tả field");
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Lưu thất bại");
      }
    });
  }

  return (
    <Portal>
    <aside
      aria-label="Field settings"
      data-fab-avoid
      className="fixed bottom-0 right-0 top-14 z-40 flex w-full flex-col border-l border-slate-200 bg-white shadow-[-12px_0_32px_-16px_rgba(15,23,42,0.25)] sm:w-[440px]"
    >
      <div className="flex shrink-0 items-center justify-between px-6 pb-3 pt-5">
        <h2 className="text-[20px] font-bold text-slate-900">Field settings</h2>
        <button onClick={onClose} aria-label="Đóng" className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100">
          <X size={18} />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 pb-8">
        <div>
          <div className="mb-2 flex items-center gap-1.5 text-[13px] font-medium text-slate-600">
            <ColumnIcon column={column.key} size={13} />
            {FIELD_TYPE_LABEL[column.type]}
          </div>
          <div className="flex h-11 items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-[15px] text-slate-500">
            <ColumnIcon column={column.key} size={16} />
            {column.label}
          </div>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[13px] font-medium text-slate-600">Mô tả</span>
            {permissions.canConfigure && !editing && (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="flex items-center gap-1 rounded-md px-2 py-1 text-[12px] font-medium text-blue-600 hover:bg-blue-50"
              >
                <Pencil size={12} /> Sửa
              </button>
            )}
          </div>
          {editing ? (
            <div className="space-y-2">
              <textarea
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                rows={10}
                className="w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-[14px] leading-relaxed outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDraft(description);
                    setEditing(false);
                  }}
                  className="rounded-md px-3 py-1.5 text-[13px] text-slate-600 hover:bg-slate-100"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={save}
                  disabled={isSaving}
                  className="rounded-md bg-blue-600 px-3 py-1.5 text-[13px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {isSaving ? "Đang lưu…" : "Lưu"}
                </button>
              </div>
            </div>
          ) : (
            <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-slate-800">{description}</p>
          )}
        </div>

        {column.key === "theme" && <ThemeOptions spaceId={spaceId} themes={themes} usage={themeUsage} canAdd={permissions.canEditOwn} canChange={permissions.canDelete} />}

        {column.type === "rating" && (
          <div>
            <div className="mb-3 text-[13px] font-medium text-slate-600">Formatting</div>
            <div className="space-y-2.5">
              {[1, 2, 3, 4, 5].map((level) => (
                <div key={level} className="flex items-center gap-2">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <span key={n} className={`rounded-full ${n <= level ? `h-4 w-4 ${dotColor(level)}` : "h-1.5 w-1.5 bg-slate-300"} `} />
                  ))}
                  <span className="ml-2 text-[12px] text-slate-400">{level}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {column.type === "formula" && (
          <div>
            <div className="mb-3 text-[13px] font-medium text-slate-600">Formatting</div>
            <div className="space-y-2 text-[13px]">
              <div className="flex items-center gap-3"><span className="w-14 rounded-md bg-emerald-50 py-0.5 text-center font-semibold text-emerald-700">≥ 10</span> Nên làm ngay</div>
              <div className="flex items-center gap-3"><span className="w-14 rounded-md bg-blue-50 py-0.5 text-center font-semibold text-blue-700">5 – 10</span> Ưu tiên khá</div>
              <div className="flex items-center gap-3"><span className="w-14 rounded-md bg-amber-50 py-0.5 text-center font-semibold text-amber-700">&lt; 5</span> Xếp sau</div>
            </div>
          </div>
        )}

        {column.type === "status" && (
          <div>
            <div className="mb-3 text-[13px] font-medium text-slate-600">Options</div>
            <div className="flex flex-wrap gap-2">
              {STATUS.map((s) => (
                <span key={s.value} className={`rounded-md px-2.5 py-1 text-[13px] font-medium ${s.cls}`}>{s.label}</span>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
    </Portal>
  );
}

/** Quản lý option của field Theme (kiểu Jira): thêm, đổi tên, xoá. */
interface ThemeOptionsProps {
  spaceId: string;
  themes: string[];
  usage: Record<string, number>;
  /** Thêm theme ("issue.edit_own" — ai sửa được feedback của mình). */
  canAdd: boolean;
  /** Đổi tên / xoá theme ("issue.delete"). */
  canChange: boolean;
}

function ThemeOptions({ spaceId, themes, usage, canAdd, canChange }: ThemeOptionsProps) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [newName, setNewName] = useState("");
  const [isPending, start] = useTransition();

  const run = (fn: () => Promise<unknown>, ok: string, after?: () => void) =>
    start(async () => {
      try {
        await fn();
        after?.();
        toast.success(ok);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Thao tác thất bại");
      }
    });

  return (
    <div>
      <div className="mb-2 text-[13px] font-medium text-slate-600">Options ({themes.length})</div>
      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        {themes.map((t) => (
          <li key={t} className="group flex items-center gap-2 px-3 py-2">
            {editing === t ? (
              <>
                <input
                  autoFocus
                  value={draft}
                  maxLength={50}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && draft.trim()) run(() => renameFeedbackTheme(t, draft, spaceId), "Đã đổi tên theme", () => setEditing(null));
                    if (e.key === "Escape") setEditing(null);
                  }}
                  className="h-8 min-w-0 flex-1 rounded-md border border-slate-300 px-2 text-[13px] outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                />
                <button
                  type="button"
                  disabled={!draft.trim() || isPending}
                  onClick={() => run(() => renameFeedbackTheme(t, draft, spaceId), "Đã đổi tên theme", () => setEditing(null))}
                  className="rounded-md bg-blue-600 px-2.5 py-1 text-[12px] font-semibold text-white disabled:opacity-50"
                >
                  Save
                </button>
                <button type="button" onClick={() => setEditing(null)} className="rounded-md px-2 py-1 text-[12px] text-slate-600 hover:bg-slate-100">
                  Cancel
                </button>
              </>
            ) : (
              <>
                <span className="min-w-0 flex-1 truncate text-[14px] text-slate-800">{t}</span>
                <span className="shrink-0 text-[12px] text-slate-400">{usage[t] ?? 0}</span>
                {canChange && (
                  <span className="flex shrink-0 gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                    <button
                      type="button"
                      aria-label={`Đổi tên ${t}`}
                      onClick={() => {
                        setEditing(t);
                        setDraft(t);
                      }}
                      className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Xoá ${t}`}
                      onClick={() => {
                        const n = usage[t] ?? 0;
                        if (confirm(`Xoá theme "${t}"?${n ? ` ${n} feedback đang dùng sẽ về "No theme".` : ""}`)) run(() => deleteFeedbackTheme(t, spaceId), "Đã xoá theme");
                      }}
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 size={13} />
                    </button>
                  </span>
                )}
              </>
            )}
          </li>
        ))}
        {themes.length === 0 && <li className="px-3 py-2 text-[13px] text-slate-400">Chưa có theme nào</li>}
      </ul>
      {canAdd && (
        <div className="mt-2 flex gap-2">
          <input
            value={newName}
            maxLength={50}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && newName.trim()) run(() => addFeedbackTheme(newName, spaceId), "Đã thêm theme", () => setNewName(""));
            }}
            placeholder="Thêm theme mới…"
            className="h-9 min-w-0 flex-1 rounded-md border border-slate-300 px-3 text-[13px] outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
          />
          <button
            type="button"
            disabled={!newName.trim() || isPending}
            onClick={() => run(() => addFeedbackTheme(newName, spaceId), "Đã thêm theme", () => setNewName(""))}
            className="flex items-center gap-1 rounded-md bg-blue-600 px-3 text-[13px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Plus size={14} /> Add
          </button>
        </div>
      )}
    </div>
  );
}
