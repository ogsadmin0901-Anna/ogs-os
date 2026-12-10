import { updateWorkItem } from "@/actions/work-items";
import { updateWorkItemRepos } from "@/actions/work-item-repos";
import type { Ymd } from "@/lib/calendar-time";
import { formatYmd } from "@/lib/projects/format";
import type { ProjectPerson } from "@/lib/projects/types";
import { taskStatusLabel, type TaskStatus } from "@/components/projects/project-ui";
import type { Translate } from "@/i18n/translate";
import type { AppLocale } from "@/i18n/locale";

// Sửa 1 việc ngay trên dòng việc của dự án (qua updateWorkItem / updateWorkItemRepos — tự kiểm quyền như mọi nơi): lệnh lưu + câu báo
// thành công / lỗi.

export interface TaskEdit {
  run: () => Promise<unknown>;
  ok?: string;
  fail: string;
}

export const assignEdit = (t: Translate, taskId: string, person: ProjectPerson | null): TaskEdit => ({
  run: () => updateWorkItem(taskId, { assigneeId: person?.id ?? null }),
  ok: person ? t("daGiaoViecCho", { name: person.name }) : t("daBoNguoiLam"),
  fail: t("khongGiaoDuocViec"),
});

export const deadlineEdit = (t: Translate, taskId: string, deadline: Ymd | null, locale: AppLocale): TaskEdit => ({
  run: () => updateWorkItem(taskId, { deadline }),
  ok: deadline ? t("daDoiHanSang", { value: formatYmd(deadline, true, locale) }) : t("daXoaHan"),
  fail: t("khongDoiDuocHan"),
});

export const statusEdit = (t: Translate, tStatus: Translate, taskId: string, status: TaskStatus, blockedReason?: string): TaskEdit => ({
  run: () => updateWorkItem(taskId, status === "BLOCKED" ? { status, blockedReason: blockedReason ?? null } : { status }),
  ok: t("daChuyenSang", { value: taskStatusLabel(tStatus, status) }),
  fail: t("khongDoiDuocTrangThai"),
});

/** Thay cả bộ repo của việc (updateWorkItemRepos — quyền sửa việc, hoặc người duyệt plan đang chờ duyệt). */
export const reposEdit = (t: Translate, taskId: string, repoKeys: string[], ok: string): TaskEdit => ({
  run: () => updateWorkItemRepos(taskId, repoKeys),
  ok,
  fail: t("khongLuuDuocRepoCua"),
});
