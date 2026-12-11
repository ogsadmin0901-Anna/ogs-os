"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ChevronDown, ChevronUp, Eye, EyeOff, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { updateSpaceMenu } from "@/actions/space-menu";
import { actionErrorMessage } from "@/lib/action-error";
import { SPACE_MENU_FIXED_CODE, type SpaceMenuCode } from "@/lib/space-menu-model";
import { useTranslations } from "next-intl";

// Cài đặt → Menu (OGS-1): quản trị space đổi thứ tự (mũi tên lên / xuống) và ẩn / hiện các mục trên thanh menu của space.
// Settings luôn cuối, không ẩn được. Lưu lỗi → giữ nguyên các thay đổi chưa lưu.

export interface SpaceMenuSettingsRow {
  code: SpaceMenuCode;
  label: string;
  hidden: boolean;
}

interface Props {
  spaceId: string;
  /** Mục loại space này có, đã xếp theo cấu hình đang lưu (Settings cuối). */
  initialItems: SpaceMenuSettingsRow[];
  /** Thứ tự mặc định (chưa cấu hình) — cho nút "Về mặc định". */
  defaultItems: SpaceMenuSettingsRow[];
}

const sameRows = (a: SpaceMenuSettingsRow[], b: SpaceMenuSettingsRow[]) =>
  a.length === b.length && a.every((r, i) => r.code === b[i].code && r.hidden === b[i].hidden);

export function SpaceMenuSettings({ spaceId, initialItems, defaultItems }: Props) {
  const t = useTranslations("components.spaces.spaceMenuSettings");
  const router = useRouter();
  const [saved, setSaved] = useState(initialItems);
  const [items, setItems] = useState(initialItems);
  const [saving, setSaving] = useState(false);

  const fixed = items.filter((r) => r.code === SPACE_MENU_FIXED_CODE);
  const movable = items.filter((r) => r.code !== SPACE_MENU_FIXED_CODE);
  const dirty = !sameRows(items, saved);

  function move(index: number, delta: -1 | 1) {
    const to = index + delta;
    if (to < 0 || to >= movable.length) return;
    const next = [...movable];
    [next[index], next[to]] = [next[to], next[index]];
    setItems([...next, ...fixed]);
  }

  function toggle(code: SpaceMenuCode) {
    setItems(items.map((r) => (r.code === code && code !== SPACE_MENU_FIXED_CODE ? { ...r, hidden: !r.hidden } : r)));
  }

  async function handleSave() {
    setSaving(true);
    try {
      await updateSpaceMenu(spaceId, {
        order: movable.map((r) => r.code),
        hidden: movable.filter((r) => r.hidden).map((r) => r.code),
      });
      setSaved(items);
      toast.success(t("daLuuMenuCuaSpace"));
      router.refresh();
    } catch (err) {
      // Giữ nguyên `items` (thay đổi chưa lưu) để người dùng bấm Lưu lại.
      toast.error(actionErrorMessage(err, t("khongLuuDuocMenuVui")));
    } finally {
      setSaving(false);
    }
  }

  const rowClass = "flex items-center gap-3 px-4 py-2.5";
  const iconBtn =
    "inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:pointer-events-none disabled:opacity-30";

  return (
    <div className="space-y-4">
      <ul className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200 bg-white">
        {movable.map((row, i) => (
          <li key={row.code} className={rowClass}>
            <span className="w-6 shrink-0 text-right text-[12px] tabular-nums text-slate-400">{i + 1}</span>
            <span className={`flex-1 text-[13px] font-medium ${row.hidden ? "text-slate-400 line-through" : "text-slate-800"}`}>
              {row.label}
            </span>
            {row.hidden && <span className="text-[11px] font-medium text-slate-400">{t("dangAn")}</span>}
            <button
              type="button"
              onClick={() => toggle(row.code)}
              className={iconBtn}
              aria-label={row.hidden ? t("hien", { label: row.label }) : t("an", { label: row.label })}
              title={row.hidden ? t("hienTrenMenu") : t("anKhoiMenu")}
            >
              {row.hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
            <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className={iconBtn}
              aria-label={t("duaLen", { label: row.label })} title={t("duaLenB")}>
              <ChevronUp className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => move(i, 1)} disabled={i === movable.length - 1} className={iconBtn}
              aria-label={t("duaXuong", { label: row.label })} title={t("duaXuongB")}>
              <ChevronDown className="h-4 w-4" />
            </button>
          </li>
        ))}
        {fixed.map((row) => (
          <li key={row.code} className={`${rowClass} bg-slate-50/60`}>
            <span className="w-6 shrink-0" />
            <span className="flex-1 text-[13px] font-medium text-slate-800">{row.label}</span>
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
              <Lock className="h-3.5 w-3.5" aria-hidden />
              {t("luonHienLuonOCuoi")}
            </span>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => setItems(defaultItems)}
          disabled={saving || sameRows(items, defaultItems)}
          className="h-9 px-4 text-[13px]"
        >
          {t("veMacDinh")}
        </Button>
        <Button
          type="button"
          onClick={handleSave}
          disabled={saving || !dirty}
          className="h-9 bg-blue-600 px-5 text-[13px] font-medium shadow-sm hover:bg-blue-700"
        >
          {saving ? t("dangLuu") : t("luu")}
        </Button>
      </div>
    </div>
  );
}
