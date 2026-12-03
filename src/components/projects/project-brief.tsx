"use client";

// 2 khối đầu tab Tổng quan dự án (spec EXC-1827): "What we're doing" → "Why we're doing it", nằm trên khối Mục tiêu. Có chữ: hiện
// nội dung giữ xuống dòng. Trống: dòng mô tả + nút "Thêm…" (chỉ người sửa được dự án) mở hộp "Sửa dự án" ở đúng ô — như
// "Ghi mục tiêu của dự án". Sửa / lưu qua updateProject.

import { Pencil, Plus } from "lucide-react";
import { ClampText } from "@/components/ui/clamp-text";
import { PROJECT_BRIEF_FIELDS } from "@/lib/projects/project-brief";
import type { ProjectDetail } from "@/lib/projects/types";
import { cn } from "@/lib/utils";
import type { EditFocus } from "./project-edit-dialog";
import { BLOCK_TITLE, CARD, SMALL_BUTTON } from "./project-ui";

export function ProjectBrief({ detail, onEdit }: { detail: ProjectDetail; onEdit: (focus: EditFocus) => void }) {
  return (
    <>
      {PROJECT_BRIEF_FIELDS.map((field) => {
        const text = (detail[field.key] ?? "").trim();
        const titleId = `project-brief-${field.key}`;
        return (
          <section key={field.key} data-project-brief={field.key} aria-labelledby={titleId} className={cn(CARD, "p-4 sm:p-5")}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id={titleId} className={BLOCK_TITLE}>
                {field.title}
              </h3>
              {text && detail.canEdit && (
                <button type="button" onClick={() => onEdit(field.key)} aria-label={`Sửa ${field.title}`} className={cn(SMALL_BUTTON, "-my-1")}>
                  <Pencil size={14} aria-hidden />
                  Sửa
                </button>
              )}
            </div>
            {text ? (
              <div className="mt-2.5 min-w-0">
                <ClampText text={text} lines={6} className="text-[14px] leading-relaxed text-slate-800" />
              </div>
            ) : (
              <>
                <p className="mt-1 text-[13px] text-slate-500">{field.description}</p>
                {detail.canEdit && (
                  <button
                    type="button"
                    data-project-brief-add={field.key}
                    onClick={() => onEdit(field.key)}
                    aria-label={`Thêm ${field.title}`}
                    className={cn(SMALL_BUTTON, "-ml-2.5 mt-1.5 text-blue-700 hover:bg-blue-50")}
                  >
                    <Plus size={14} aria-hidden />
                    Thêm…
                  </button>
                )}
              </>
            )}
          </section>
        );
      })}
    </>
  );
}
