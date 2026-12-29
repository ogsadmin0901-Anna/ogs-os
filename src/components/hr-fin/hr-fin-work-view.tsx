"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { LayoutGrid, List, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CustomSelect } from "@/components/custom-select";
import { SpaceBoard } from "@/components/spaces/space-board";
import { HrFinCreateDialog } from "@/components/hr-fin/hr-fin-create-dialog";
import { TaskCreateStudio } from "@/components/create-studio/task-create-studio";
import type { TaskStudioContext } from "@/lib/tasks/task-studio-model";
import { comparePeriodKeys, formatPeriodKey, hrFinWorkTypeLabelKey, isSelectablePeriodKey } from "@/lib/hr-fin/hr-fin-model";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { resolveListState } from "@/lib/screen-state-model";
import { useSpaceCan } from "@/components/spaces/space-permissions-context";
import { statusBadge } from "@/lib/work-item-status";
import type { WorkStageTone } from "@/lib/work-stage-model";

type Person = { id: string; name: string; avatarUrl?: string | null };

export interface HrFinWorkRow {
  id: string;
  title: string;
  status: string;
  priority: string;
  points: number;
  taskNumber: number | null;
  taskCode?: string | null;
  epic: { id: string; title: string } | null;
  assignee: Person | null;
  manager?: Person | null;
  _count: { subtasks: number };
  subtasks: { status: string }[];
  workItemType?: { name: string } | null;
  atRisk?: boolean;
  riskNote?: string | null;
  /** Giai đoạn AI — Bảng bản điện thoại hiện nhãn nhỏ (OGS-281). */
  workStage?: { label: string; tone: WorkStageTone; hint?: string } | null;
  opsGroup: "HR" | "FIN" | null;
  periodKey: string | null;
  reviewerId: string | null;
  deadline: string | null;
}

/** "2026-12-31" → "31/12/2026". */
function dmy(ymd: string | null): string {
  if (!ymd) return "";
  const [y, m, d] = ymd.split("-");
  return `${d}/${m}/${y}`;
}

/**
 * Tab "Việc" của space HR & FIN (OGS-148): Danh sách / Bảng (Bảng dùng lại SpaceBoard với tên trạng thái HR & FIN), lọc Nhóm + Kỳ,
 * nút "Tạo việc" (form có Kỳ / Nhóm / Người duyệt / Link tài liệu / Nhân viên liên quan).
 */
export function HrFinWorkView({ items, members, spaceId, spaceKey, workTypes }: {
  items: HrFinWorkRow[];
  members: { id: string; name: string; role: string; avatarUrl?: string | null; isAgent?: boolean }[];
  spaceId: string;
  spaceKey: string;
  workTypes: { id: string; name: string }[];
}) {
  const t = useTranslations("components.hrFin.hrFinWorkView");
  const tStatus = useTranslations("common.workStatusHrFin");
  const tType = useTranslations("common.hrFinWorkType");
  const canCreate = useSpaceCan(spaceId)("issue.create");
  const [view, setView] = useState<"list" | "board">("list");
  const [group, setGroup] = useState("all");
  const [period, setPeriod] = useState("all");
  const [creating, setCreating] = useState(false);

  const periods = useMemo(
    // OGS-286: ô lọc Kỳ không hiện kỳ trước 2026 (việc kỳ cũ vẫn ở "Tất cả kỳ").
    () => [...new Set(items.map((i) => i.periodKey).filter((k): k is string => !!k && isSelectablePeriodKey(k)))].sort((a, b) => comparePeriodKeys(b, a)),
    [items],
  );
  const filtered = useMemo(
    () => items.filter((i) =>
      (group === "all" || (group === "none" ? !i.opsGroup : i.opsGroup === group))
      && (period === "all" || (period === "none" ? !i.periodKey : i.periodKey === period))),
    [items, group, period],
  );
  // 5 trạng thái dùng chung (OGS-167) cho cả Danh sách lẫn Bảng: chưa có việc → "Chưa có dữ liệu" (+ Tạo việc khi có quyền); lọc Nhóm / Kỳ
  // ra rỗng → "Không có kết quả" + Xoá bộ lọc.
  const listState = resolveListState(items.length, filtered.length, group !== "all" || period !== "all");
  const clearFilters = () => { setGroup("all"); setPeriod("all"); };
  // Loại việc nạp sẵn (tên chưa đổi) hiện theo ngôn ngữ; tên quản trị space tự đặt / đã đổi giữ nguyên.
  const typeLabel = (name: string) => {
    const key = hrFinWorkTypeLabelKey(name);
    return key ? tType(key) : name;
  };
  const nameOf = useMemo(() => new Map(members.map((m) => [m.id, m.name])), [members]);
  const humans = useMemo(() => members.filter((m) => !m.isAgent).map((m) => ({ id: m.id, name: m.name })), [members]);
  const boardMembers = useMemo(() => members.map(({ id, name, role, avatarUrl }) => ({ id, name, role, avatarUrl })), [members]);
  // OGS-369: "Tạo việc" (nút trên + cột Bảng) mở form Tạo việc chung, nơi lưu = space HR & FIN này; Nhóm đang lọc HR → Nhân sự, FIN → Tài
  // chính. Kỳ / Nhân viên liên quan / Loại sửa ở chi tiết việc sau khi tạo. Cờ createStudio.task tắt → form HR & FIN cũ.
  const createContext = useMemo<Partial<TaskStudioContext>>(
    () => (group === "HR" ? { source: "people", area: "PEOPLE" } : group === "FIN" ? { source: "finance", area: "FINANCE" } : { source: "finance" }),
    [group],
  );

  const groupOptions = [
    { value: "all", label: t("tatCaNhom") },
    { value: "HR", label: t("nhomHr") },
    { value: "FIN", label: t("nhomFin") },
    { value: "none", label: t("chuaCoNhom") },
  ];
  const periodOptions = [
    { value: "all", label: t("tatCaKy") },
    ...periods.map((k) => ({ value: k, label: formatPeriodKey(k) })),
    { value: "none", label: t("khongCoKy") },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2.5">
        <div className="inline-flex rounded-md border border-slate-200 p-0.5" role="group" aria-label={t("cheDoXem")}>
          <button type="button" onClick={() => setView("list")} aria-pressed={view === "list"}
            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[12px] ${view === "list" ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-50"}`}>
            <List className="h-3.5 w-3.5" />{t("danhSach")}
          </button>
          <button type="button" onClick={() => setView("board")} aria-pressed={view === "board"}
            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[12px] ${view === "board" ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-50"}`}>
            <LayoutGrid className="h-3.5 w-3.5" />{t("bang")}
          </button>
        </div>
        <div className="w-[150px]"><CustomSelect value={group} onChange={setGroup} options={groupOptions} size="sm" aria-label={t("nhom")} /></div>
        <div className="w-[150px]"><CustomSelect value={period} onChange={setPeriod} options={periodOptions} size="sm" aria-label={t("ky")} /></div>
        <span className="text-[12px] text-slate-500">{t("soViec", { count: filtered.length })}</span>
        <div className="ml-auto">
          <Button size="sm" onClick={() => setCreating(true)}><Plus className="mr-1 h-3.5 w-3.5" />{t("taoViec")}</Button>
        </div>
      </div>

      {listState !== "ready" ? (
        <div className="min-h-0 flex-1 overflow-auto px-4 py-3">
          {listState === "empty" ? (
            <ScreenEmpty
              title={t("chuaCoViecNao")}
              hint={t("goiYTaoViec")}
              action={canCreate ? (
                <Button size="sm" onClick={() => setCreating(true)}><Plus className="mr-1 h-3.5 w-3.5" />{t("taoViec")}</Button>
              ) : undefined}
            />
          ) : (
            <ScreenNoResults hint={t("khongCoViecKhop")} onClear={clearFilters} />
          )}
        </div>
      ) : view === "board" ? (
        <div className="min-h-0 flex-1">
          <SpaceBoard workItems={filtered} members={boardMembers} spaceId={spaceId} spaceKey={spaceKey} workKind={null} statusNamespace="common.workStatusHrFin"
            createContext={createContext} />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto px-4 py-3">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-slate-200 text-left text-[11px] uppercase tracking-wide text-slate-500">
                <th className="py-2 pr-3 font-medium">{t("ma")}</th>
                <th className="py-2 pr-3 font-medium">{t("ten")}</th>
                <th className="py-2 pr-3 font-medium">{t("nhom")}</th>
                <th className="py-2 pr-3 font-medium">{t("ky")}</th>
                <th className="py-2 pr-3 font-medium">{t("nguoiLam")}</th>
                <th className="py-2 pr-3 font-medium">{t("nguoiDuyet")}</th>
                <th className="py-2 pr-3 font-medium">{t("han")}</th>
                <th className="py-2 font-medium">{t("trangThai")}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((i) => (
                <tr key={i.id} className="border-b border-slate-100 hover:bg-slate-50">
                  <td className="whitespace-nowrap py-2 pr-3 font-mono text-[12px] text-slate-500">{i.taskCode ?? ""}</td>
                  <td className="py-2 pr-3">
                    <Link href={`/spaces/${spaceId}/work-items/${i.id}`} className="font-medium text-slate-900 hover:text-blue-600 hover:underline">{i.title}</Link>
                    {i.workItemType && <span className="ml-2 text-[11px] text-slate-400">{typeLabel(i.workItemType.name)}</span>}
                  </td>
                  <td className="py-2 pr-3 text-slate-600">{i.opsGroup === "HR" ? t("nhomHr") : i.opsGroup === "FIN" ? t("nhomFin") : "—"}</td>
                  <td className="whitespace-nowrap py-2 pr-3 text-slate-600">{formatPeriodKey(i.periodKey) || "—"}</td>
                  <td className="py-2 pr-3 text-slate-600">{i.assignee?.name ?? t("chuaGan")}</td>
                  <td className="py-2 pr-3 text-slate-600">{i.reviewerId ? (nameOf.get(i.reviewerId) ?? "—") : t("chuSpace")}</td>
                  <td className="whitespace-nowrap py-2 pr-3 text-slate-600">{dmy(i.deadline) || "—"}</td>
                  <td className="py-2">
                    <span className={`inline-flex rounded border px-1.5 py-0.5 text-[11px] font-medium ${statusBadge(i.status)}`}>{tStatus(i.status)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {creating && (
        <TaskCreateStudio
          context={{ source: "finance", ...createContext, spaceId }}
          spaceFromContext
          notify
          onClose={() => setCreating(false)}
          legacy={() => (
            <HrFinCreateDialog open onClose={() => setCreating(false)} spaceId={spaceId} members={humans} workTypes={workTypes}
              defaultGroup={group === "HR" || group === "FIN" ? group : null} />
          )}
        />
      )}
    </div>
  );
}
