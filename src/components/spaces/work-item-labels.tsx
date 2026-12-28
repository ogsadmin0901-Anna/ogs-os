"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { addLabelToStory, removeLabelFromStory, createLabel, getLabels } from "@/actions/labels";
import { toastActionError } from "@/lib/toast-helpers";
import {
  LABEL_NAME_MAX, LABEL_PRESET_COLORS, canRemoveLabel, creatableLabelName, pickableLabels, withLabel, withoutLabel, type LabelItem,
} from "@/lib/work-item-labels-model";

// OGS-333: ô Nhãn (sys:labels) trong khung chi tiết việc — hiện nhãn đã gắn, gắn nhãn có sẵn của space, tạo nhãn mới rồi gắn luôn, gỡ nhãn.
// Lưu ngay mỗi lần bấm (gắn / gỡ = quyền SỬA việc; tạo nhãn = quyền tạo của space — server kiểm lại, src/actions/labels.ts).
// Nhãn "ai:*" (trạng thái dây chuyền AI) chỉ xem: không gắn / gỡ tay. Không đổi tên / màu / xoá nhãn của space ở đây.

const ADD_TRIGGER_CLASS =
  "inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 disabled:pointer-events-none disabled:opacity-60 max-md:h-10 max-md:text-[14px]";

interface WorkItemLabelsProps {
  workItemId: string;
  spaceId: string;
  /** Nhãn đang gắn trên việc (getWorkItem). */
  assigned: LabelItem[];
  /** Không có quyền sửa việc → chỉ xem, không nút thêm / gỡ. */
  readOnly?: boolean;
  /** Có quyền tạo nhãn trong space (issue.create) → hiện "Tạo nhãn mới". */
  canCreate?: boolean;
}

export function WorkItemLabels({ workItemId, spaceId, assigned: assignedProp, readOnly = false, canCreate = true }: WorkItemLabelsProps) {
  const t = useTranslations("components.spaces.workItemLabels");
  const router = useRouter();
  const [assigned, setAssigned] = useState<LabelItem[]>(assignedProp);
  // Máy chủ trả nhãn mới (router.refresh / mở việc khác) → ô theo (mẫu "adjust state on prop change").
  const propKey = assignedProp.map((l) => `${l.id}:${l.name}:${l.color}`).join("|");
  const [seenKey, setSeenKey] = useState(propKey);
  if (seenKey !== propKey) {
    setSeenKey(propKey);
    setAssigned(assignedProp);
  }

  const [open, setOpen] = useState(false);
  const [available, setAvailable] = useState<LabelItem[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [color, setColor] = useState<string>(LABEL_PRESET_COLORS[0]);
  const [pending, setPending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Danh sách nhãn của space: tải khi mở ô thêm lần đầu.
  useEffect(() => {
    if (!open || available !== null) return;
    let alive = true;
    getLabels(spaceId)
      .then((rows) => { if (alive) { setAvailable(rows.map((l) => ({ id: l.id, name: l.name, color: l.color }))); setLoadFailed(false); } })
      .catch(() => { if (alive) setLoadFailed(true); });
    return () => { alive = false; };
  }, [open, available, spaceId]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const options = available ? pickableLabels(available, assigned, query) : [];
  const newName = canCreate && available ? creatableLabelName(query, available) : null;
  const noCreateRight = !canCreate && !!available && !!query.trim() && options.length === 0;

  function close() {
    setOpen(false);
    setQuery("");
  }

  async function add(label: LabelItem) {
    const before = assigned;
    setAssigned(withLabel(assigned, label));
    setPending(true);
    try {
      await addLabelToStory(workItemId, label.id);
      setQuery("");
      router.refresh();
    } catch (err) {
      setAssigned(before);
      toastActionError(err, t("khongLuuDuoc"));
    } finally {
      setPending(false);
    }
  }

  async function remove(label: LabelItem) {
    const before = assigned;
    setAssigned(withoutLabel(assigned, label.id));
    setPending(true);
    try {
      await removeLabelFromStory(workItemId, label.id);
      router.refresh();
    } catch (err) {
      setAssigned(before);
      toastActionError(err, t("khongLuuDuoc"));
    } finally {
      setPending(false);
    }
  }

  async function create(name: string) {
    setPending(true);
    try {
      // Bước 1: tạo nhãn trong space. Lỗi ở đây → "Chưa tạo được nhãn".
      let label: LabelItem;
      try {
        const created = await createLabel({ name, color, spaceId });
        label = { id: created.id, name: created.name, color: created.color };
      } catch (err) {
        toastActionError(err, t("khongTaoDuoc"));
        return;
      }
      setAvailable((prev) => (prev ? withLabel(prev, label) : [label]));
      setQuery("");
      // Bước 2: gắn vào việc. Nhãn đã được tạo rồi (vẫn nằm trong danh sách để chọn lại) → lỗi thì báo "chưa lưu được".
      try {
        await addLabelToStory(workItemId, label.id);
        setAssigned((prev) => withLabel(prev, label));
        router.refresh();
      } catch (err) {
        toastActionError(err, t("khongLuuDuoc"));
      }
    } finally {
      setPending(false);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") { e.preventDefault(); close(); return; }
    if (e.key !== "Enter" || pending) return;
    e.preventDefault();
    const exact = options.find((l) => l.name.trim().toLocaleLowerCase("vi") === query.trim().toLocaleLowerCase("vi"));
    if (exact) void add(exact);
    else if (newName) void create(newName);
    else if (options.length === 1) void add(options[0]);
  }

  return (
    <div className="min-w-0 space-y-2" aria-busy={pending}>
      <div className="flex min-h-8 flex-wrap items-center gap-1.5">
        {assigned.map((label) => (
          <LabelChip key={label.id} label={label} disabled={pending}
            onRemove={!readOnly && canRemoveLabel(label) ? () => void remove(label) : undefined} />
        ))}
        {assigned.length === 0 && (readOnly || !open) && (
          <span className="px-2 text-[12px] text-slate-400 max-md:text-[14px]">{t("chuaCoNhan")}</span>
        )}
        {!readOnly && !open && (
          <button type="button" onClick={() => setOpen(true)} disabled={pending} className={ADD_TRIGGER_CLASS}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            {t("themNhan")}
          </button>
        )}
      </div>

      {!readOnly && open && (
        <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-2.5 shadow-sm">
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            maxLength={LABEL_NAME_MAX}
            placeholder={canCreate ? t("timHoacTao") : t("timNhan")}
            aria-label={canCreate ? t("timHoacTao") : t("timNhan")}
            className="h-8 w-full rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-800 placeholder:text-slate-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 max-md:h-10 max-md:text-[16px]"
          />

          {available === null && !loadFailed && <p className="px-1 text-[12px] text-slate-400">{t("dangTai")}</p>}
          {loadFailed && <p className="px-1 text-[12px] text-red-600">{t("khongTaiDuoc")}</p>}

          {available !== null && (
            options.length > 0 ? (
              <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto p-0.5">
                {options.map((label) => (
                  <button key={label.id} type="button" onClick={() => void add(label)} disabled={pending}
                    title={t("ganNhan", { name: label.name })}
                    className="inline-flex max-w-full items-center gap-1 truncate rounded-full px-2.5 py-0.5 text-[12px] font-semibold text-white shadow-sm transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 disabled:opacity-50 max-md:py-1.5 max-md:text-[14px]"
                    style={{ background: label.color }}>
                    <span aria-hidden="true">+</span>
                    <span className="truncate">{label.name}</span>
                  </button>
                ))}
              </div>
            ) : (
              !newName && !noCreateRight && (
                <p className="px-1 text-[12px] text-slate-400">{query.trim() ? t("khongCoNhanKhop") : t("khongConNhanDeGan")}</p>
              )
            )
          )}

          {noCreateRight && <p className="px-1 text-[12px] text-slate-500">{t("khongCoQuyenTao")}</p>}

          {newName && (
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2">
              <div className="flex gap-1" role="radiogroup" aria-label={t("mauNhan")}>
                {LABEL_PRESET_COLORS.map((c, i) => (
                  <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={t("mauSo", { n: i + 1 })}
                    onClick={() => setColor(c)}
                    className={`h-5 w-5 rounded-full border-2 transition-transform hover:scale-110 max-md:h-7 max-md:w-7 ${color === c ? "border-slate-800" : "border-transparent"}`}
                    style={{ background: c }} />
                ))}
              </div>
              <button type="button" onClick={() => void create(newName)} disabled={pending}
                className="inline-flex min-w-0 items-center rounded-md bg-blue-600 px-3 py-1 text-[12px] font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 max-md:py-2 max-md:text-[14px]">
                <span className="truncate">{pending ? t("dangLuu") : t("taoNhan", { name: newName })}</span>
              </button>
            </div>
          )}

          <div className="flex justify-end">
            <button type="button" onClick={close} className="rounded px-2 py-1 text-[12px] text-slate-500 hover:bg-slate-100 hover:text-slate-700 max-md:py-2 max-md:text-[14px]">
              {t("dong")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function LabelChip({ label, disabled, onRemove }: { label: LabelItem; disabled: boolean; onRemove?: () => void }) {
  const t = useTranslations("components.spaces.workItemLabels");
  const locked = !canRemoveLabel(label);
  return (
    <span
      className={`inline-flex h-6 max-w-full items-center gap-0.5 rounded-full text-[12px] font-semibold text-white shadow-sm max-md:h-8 max-md:text-[14px] ${onRemove ? "pl-2.5 pr-0.5" : "px-2.5"}`}
      style={{ background: label.color }}
      title={locked ? t("nhanAiKhoa") : undefined}>
      <span className="truncate">{label.name}</span>
      {onRemove && (
        <button type="button" onClick={onRemove} disabled={disabled}
          aria-label={t("goNhan", { name: label.name })} title={t("goNhan", { name: label.name })}
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-black/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:opacity-50 max-md:h-7 max-md:w-7">
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
        </button>
      )}
    </span>
  );
}
