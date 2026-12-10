"use client";

import { useMemo } from "react";
import { GoalNotesTab } from "@/components/goals/goal-notes-tab";
import type { NoteApi } from "@/components/goals/goal-note-kinds";
import { createProjectNote, deleteProjectNote, updateProjectNote } from "@/actions/project-activity";
import type { ProjectNoteItem } from "@/lib/projects/types";
import { useTranslations } from "next-intl";

// Tab Learnings của trang dự án (EXC-1401): dùng lại nguyên giao diện Learnings của Goal (goal-notes-tab.tsx — danh sách mới nhất
// trước, ô thêm, sửa / xoá tại chỗ) với server action của dự án. Thêm: PIC / người tạo / admin space; sửa / xoá: tác giả hoặc admin
// space (server kiểm lại ở src/actions/project-activity.ts).

export function ProjectLearningsTab({
  projectId,
  notes,
  canWrite,
  canModerate,
  currentUserId,
}: {
  projectId: string;
  notes: ProjectNoteItem[];
  canWrite: boolean;
  canModerate: boolean;
  currentUserId: string;
}) {
  const t = useTranslations("components.projects.projectLearningsTab");
  const api = useMemo<NoteApi>(
    () => ({
      create: (values) => createProjectNote({ projectId, title: values.title, body: values.body || null }),
      update: (id, values) => updateProjectNote({ id, title: values.title, body: values.body || null }),
      remove: (id) => deleteProjectNote({ id }),
    }),
    [projectId],
  );
  return (
    <div data-project-learnings>
      <GoalNotesTab
        api={api}
        kind="LEARNING"
        notes={notes}
        canWrite={canWrite}
        canModerate={canModerate}
        // Sửa / xoá: tác giả hoặc admin space (spec mục 8) — tác giả không cần còn quyền thêm.
        canModify={(note) => canModerate || note.author.id === currentUserId}
        currentUserId={currentUserId}
        copy={{
          description: t("baiHocRutRaKhi"),
          emptyTitle: t("chuaCoLearningNao"),
          noWriteHint: t("pICNguoiTaoDuAn"),
        }}
      />
    </div>
  );
}
