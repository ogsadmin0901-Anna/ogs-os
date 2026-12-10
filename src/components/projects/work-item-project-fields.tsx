"use client";

// Ô "Dự án" + "Chỉ tiêu phục vụ" trong khung chi tiết Epic / Story / Task (EXC-1791). Epic: chọn dự án → lưu ngay (setEpicProject).
// Story / Task: ô Dự án chỉ LỌC ô Epic (dự án = dự án của Epic cha, lưu khi chọn Epic); ô Chỉ tiêu mở khi Epic đã lưu thuộc dự án đó.
// Luật thuần: src/lib/projects/work-item-targets-model.ts.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { getWorkItemProjectFields, setWorkItemTargets } from "@/actions/work-item-targets";
import { setEpicProject } from "@/actions/projects";
import { actionErrorMessage } from "@/lib/action-error";
import { CustomSelect } from "@/components/custom-select";
import { TargetsMultiSelect } from "@/components/projects/targets-multi-select";
import { epicAfterProjectChange, epicsForProject, projectOfEpic, targetFieldState, targetOptionLabel, type WorkItemProjectFieldsData } from "@/lib/projects/work-item-targets-model";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

export const PROJECT_FIELD_LABEL = (tr: Translate) => (tr("duAn"));
export const TARGETS_FIELD_LABEL = (tr: Translate) => (tr("chiTieuPhucVu"));

interface Options {
  workItemId: string;
  /** Story / Task: Epic đang chọn trên khung (state của panel). Epic: bỏ qua. */
  epicId?: string;
  /** Story / Task: đổi dự án mà Epic đang chọn không thuộc dự án mới → panel xoá trống ô Epic (chưa lưu). */
  onClearEpic?: () => void;
  /** Khung không cho sửa (quyền phía client) — server vẫn kiểm. */
  readOnly?: boolean;
}

export interface WorkItemProjectFields {
  /** false = không hiện 2 ô (space không có Dự án / loại việc không dùng / đang tải). */
  enabled: boolean;
  kind: WorkItemProjectFieldsData["kind"];
  projectField: ReactNode;
  targetsField: ReactNode;
  /** Story / Task: lọc danh sách ô Epic theo ô Dự án. */
  filterEpics: <T extends { id: string }>(epics: readonly T[]) => T[];
  /** Story / Task: gọi sau khi lưu Epic cha (đúng / lỗi đều được) → nạp lại dự án + chỉ tiêu từ server. */
  reload: () => void;
}

export function useWorkItemProjectFields({ workItemId, epicId = "", onClearEpic, readOnly = false }: Options): WorkItemProjectFields {
  const tlLibText = useTranslations("common.libText");
  const tr = useTranslations("components.projects.workItemProjectFields");
  const router = useRouter();
  // Kèm id việc: khung đổi sang việc khác (cùng component) thì dữ liệu cũ không hiện nhầm trong lúc tải.
  const [loaded, setLoaded] = useState<{ id: string; data: WorkItemProjectFieldsData } | null>(null);
  const data = loaded?.id === workItemId ? loaded.data : null;
  const setData = useCallback(
    (next: WorkItemProjectFieldsData | ((d: WorkItemProjectFieldsData | null) => WorkItemProjectFieldsData | null)) =>
      setLoaded((cur) => {
        const prev = cur?.id === workItemId ? cur.data : null;
        const value = typeof next === "function" ? next(prev) : next;
        return value ? { id: workItemId, data: value } : null;
      }),
    [workItemId],
  );
  // Story / Task: dự án đang chọn ở ô Dự án (lọc) — có thể khác dự án đã lưu cho tới khi chọn Epic.
  const [filterProjectId, setFilterProjectId] = useState("");
  const [savingProject, setSavingProject] = useState(false);
  // Lưu chỉ tiêu nối đuôi nhau: mỗi lần gửi cả bộ mới nhất, tránh lần gửi trước về sau ghi đè lần sau.
  const saveChain = useRef<Promise<void>>(Promise.resolve());

  const load = useCallback(
    (initial: boolean) => {
      let active = true;
      getWorkItemProjectFields(workItemId)
        .then((next) => {
          if (!active) return;
          setData(next);
          if (initial || next.projectId) setFilterProjectId(next.projectId ?? "");
        })
        .catch((err) => {
          if (active && initial) toast.error(actionErrorMessage(err, tr("khongTaiDuocDanhSach")));
        });
      return () => {
        active = false;
      };
    },
    [workItemId, setData, tr],
  );

  useEffect(() => load(true), [load]);
  const reload = useCallback(() => void load(false), [load]);

  const enabled = !!data?.enabled && !!data.kind;
  const kind = data?.kind ?? null;
  const projects = useMemo(() => data?.projects ?? [], [data]);
  const locked = readOnly || !data?.canEdit;

  async function changeEpicProject(next: string) {
    if (!data || next === (data.projectId ?? "")) return;
    const prev = data;
    setData({ ...data, projectId: next || null, targetIds: [] });
    setSavingProject(true);
    try {
      await setEpicProject({ epicId: workItemId, projectId: next || null });
      router.refresh();
    } catch (err) {
      setData(prev);
      toast.error(actionErrorMessage(err, tr("khongDoiDuocDuAn")));
    } finally {
      setSavingProject(false);
    }
  }

  function changeStoryProject(next: string) {
    setFilterProjectId(next);
    if (epicAfterProjectChange(projects, epicId, next) !== epicId) onClearEpic?.();
  }

  function saveTargets(next: string[]) {
    if (!data) return;
    setData((d) => (d ? { ...d, targetIds: next } : d));
    saveChain.current = saveChain.current.then(async () => {
      try {
        await setWorkItemTargets({ workItemId, targetIds: next });
        router.refresh();
      } catch (err) {
        toast.error(actionErrorMessage(err, tr("khongLuuDuocChiTieu")));
        reload();
      }
    });
  }

  const projectId = kind === "epic" ? (data?.projectId ?? "") : filterProjectId;
  const project = projects.find((p) => p.id === projectId) ?? null;
  // Story / Task: Epic đang chọn đã lưu VÀ thuộc dự án đang lọc → mới gắn chỉ tiêu được.
  const savedEpicProjectId = kind === "story" && epicId && projectOfEpic(projects, epicId) === data?.projectId ? (data?.projectId ?? null) : null;
  const state = targetFieldState({ kind: kind ?? "epic", projectId, epicProjectId: savedEpicProjectId, targetCount: project?.targets.length ?? 0 });
  const selectedTargets = state.locked ? [] : (data?.targetIds ?? []);

  const projectField = (
    <CustomSelect
      aria-label={PROJECT_FIELD_LABEL(tr)}
      value={projectId}
      onChange={(v) => (kind === "epic" ? void changeEpicProject(v) : changeStoryProject(v))}
      options={[{ value: "", label: tlLibText("NO_PROJECT_LABEL") }, ...projects.map((p) => ({ value: p.id, label: p.name }))]}
      placeholder={tlLibText("NO_PROJECT_LABEL")}
      alwaysSearchable
      emptyText={tr("khongTimThayDuAn")}
      disabled={locked || savingProject || data === null}
    />
  );

  const targetsField = (
    <TargetsMultiSelect
      options={(project?.targets ?? []).map((t) => ({ value: t.id, label: targetOptionLabel(t) }))}
      selected={selectedTargets}
      hint={state.hint}
      disabled={locked || state.locked}
      onChange={saveTargets}
      label={TARGETS_FIELD_LABEL(tr)}
    />
  );

  const filterEpics = useCallback(
    <T extends { id: string }>(epics: readonly T[]): T[] => (enabled && kind === "story" ? epicsForProject(epics, projects, filterProjectId) : [...epics]),
    [enabled, kind, projects, filterProjectId],
  );

  return { enabled, kind, projectField, targetsField, filterEpics, reload };
}
