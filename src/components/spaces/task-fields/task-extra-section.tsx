"use client";

import { useState } from "react";
import { CustomSelect } from "@/components/custom-select";
import { FIELD_LABEL_CLASS, PanelSection as Section } from "@/components/panel/panel-kit";
import { PeopleMultiField } from "@/components/spaces/task-fields/people-multi-field";
import { LinksField } from "@/components/spaces/task-fields/links-field";
import { fromVnLocalInput, toVnLocalInput } from "@/lib/vn-datetime-input";
import type { FreelancerView } from "@/lib/freelancers/freelancer-model";
import { useTranslations } from "next-intl";

type Person = { id: string; name: string; avatarUrl?: string | null };

/** Dữ liệu task mới (OGS-35) đọc từ work item. */
export interface TaskExtraValues {
  collaboratorIds?: string[] | null;
  /** Người phối hợp hiện tại (tên / avatar) — hiện cả người không còn trong danh sách chọn (vd Agent cũ ở space không phải OGS). */
  collaborators?: Person[] | null;
  /** Freelancer làm Người phối hợp (OGS-145) + thông tin (kể cả đã ẩn). */
  freelancerIds?: string[] | null;
  freelancers?: FreelancerView[] | null;
  reviewerId?: string | null;
  inputLinks?: string[] | null;
  resultLinks?: string[] | null;
  blockedReason?: string | null;
  remindUserIds?: string[] | null;
  remindAt?: Date | string | null;
}

const sameIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id) => b.includes(id));

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[120px_minmax(0,1fr)] items-start gap-3 py-1.5">
      <span className={`pt-2 ${FIELD_LABEL_CLASS}`}>{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/**
 * Mục "Phối hợp & kết quả" của panel việc (OGS-35): người phối hợp, người duyệt, link đầu vào / kết quả, nhắc ai / lúc nào (GMT+7),
 * lý do bị chặn (khi Bị chặn). Mỗi ô lưu ngay (autoSave của panel — lỗi máy chủ hiện toast, ô trả về giá trị cũ).
 */
export function TaskExtraSection({ item, status, members, readOnly, autoSave, onEditBlockedReason, hideResultLinks = false, onReviewerChange }: {
  item: TaskExtraValues;
  status: string;
  members: readonly Person[];
  readOnly: boolean;
  autoSave: (patch: Record<string, unknown>, revert?: () => void) => Promise<void>;
  /** Sửa lý do bị chặn (mở hộp nhập lý do của panel). */
  onEditBlockedReason: () => void;
  /** OGS-152: Task đã có mục "Kết quả" ở đầu trang → bỏ dòng Link kết quả ở đây. */
  hideResultLinks?: boolean;
  /** Người duyệt đã lưu ("" = bỏ) — panel đổi nút Gửi duyệt / Hoàn thành theo (OGS-153). */
  onReviewerChange?: (reviewerId: string) => void;
}) {
  const t = useTranslations("components.spaces.taskFields.taskExtraSection");
  const [collaboratorIds, setCollaboratorIds] = useState<string[]>(item.collaboratorIds ?? []);
  const [freelancerIds, setFreelancerIds] = useState<string[]>(item.freelancerIds ?? []);
  const [reviewerId, setReviewerId] = useState(item.reviewerId ?? "");
  const [inputLinks, setInputLinks] = useState<string[]>(item.inputLinks ?? []);
  const [resultLinks, setResultLinks] = useState<string[]>(item.resultLinks ?? []);
  const [remindUserIds, setRemindUserIds] = useState<string[]>(item.remindUserIds ?? []);
  const [remindAt, setRemindAt] = useState(toVnLocalInput(item.remindAt));

  function save<T>(value: T, prev: T, set: (v: T) => void, patch: Record<string, unknown>) {
    set(value);
    void autoSave(patch, () => set(prev));
  }

  return (
    <Section title={t("phoiHopKetQua")}>
      <fieldset disabled={readOnly} className="min-w-0">
        {status === "BLOCKED" && (
          <Row label={t("lyDoBiChan")}>
            <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-[12px] text-red-800">
              <span className="min-w-0 flex-1 whitespace-pre-line">{item.blockedReason || "—"}</span>
              {!readOnly && <button type="button" onClick={onEditBlockedReason} className="shrink-0 font-medium text-red-700 hover:underline">{t("sua")}</button>}
            </div>
          </Row>
        )}
        <Row label={t("nguoiPhoiHop")}>
          <PeopleMultiField label={t("nguoiPhoiHop")} value={collaboratorIds} members={members} disabled={readOnly}
            freelancerIds={freelancerIds} knownFreelancers={item.freelancers ?? undefined} knownPeople={item.collaborators ?? undefined}
            onSave={(ids, fls) => {
              // Chỉ gửi ô đã đổi (1 lần lưu); lỗi máy chủ → trả cả 2 ô về giá trị cũ.
              const prev = { ids: collaboratorIds, fls: freelancerIds };
              const patch: Record<string, unknown> = {};
              if (!sameIds(ids, prev.ids)) patch.collaboratorIds = ids;
              if (!sameIds(fls, prev.fls)) patch.freelancerIds = fls;
              if (Object.keys(patch).length === 0) return;
              setCollaboratorIds(ids);
              setFreelancerIds(fls);
              void autoSave(patch, () => {
                setCollaboratorIds(prev.ids);
                setFreelancerIds(prev.fls);
              });
            }} />
        </Row>
        <Row label={t("nguoiDuyet")}>
          <CustomSelect value={reviewerId} placeholder={t("chuaChon")} size="sm"
            onChange={(v) => {
              const prev = reviewerId;
              let saved = true;
              setReviewerId(v);
              // Báo panel SAU khi lưu xong (panel hỏi lại kiểu nút Gửi duyệt / Hoàn thành từ server).
              void autoSave({ reviewerId: v || null }, () => {
                saved = false;
                setReviewerId(prev);
              }).then(() => onReviewerChange?.(saved ? v : prev));
            }}
            options={[{ value: "", label: t("chuaChon") }, ...members.map((m) => ({ value: m.id, label: m.name }))]} />
        </Row>
        <Row label={t("linkDauVao")}>
          <LinksField label={t("linkDauVao")} value={inputLinks} disabled={readOnly}
            onSave={(links) => save(links, inputLinks, setInputLinks, { inputLinks: links })} />
        </Row>
        {!hideResultLinks && (
          <Row label={t("linkKetQua")}>
            <LinksField label={t("linkKetQua")} value={resultLinks} disabled={readOnly}
              onSave={(links) => save(links, resultLinks, setResultLinks, { resultLinks: links })} />
          </Row>
        )}
        <Row label={t("nhacAi")}>
          <PeopleMultiField label={t("nhacAi")} value={remindUserIds} members={members} disabled={readOnly}
            onSave={(ids) => save(ids, remindUserIds, setRemindUserIds, { remindUserIds: ids })} />
        </Row>
        <Row label={t("nhacLucGMT7")}>
          <input type="datetime-local" value={remindAt} aria-label={t("nhacLucGioVietNam")}
            onChange={(e) => setRemindAt(e.target.value)}
            onBlur={(e) => {
              const next = e.target.value;
              const prev = toVnLocalInput(item.remindAt);
              if (next === prev) return;
              save(next, prev, setRemindAt, { remindAt: next ? fromVnLocalInput(next) : null });
            }}
            className="h-9 w-full rounded-md border border-slate-200 px-2 text-[12px] focus:outline-none focus:ring-1 focus:ring-blue-400" />
          {remindAt && remindUserIds.length === 0 && <p className="mt-1 text-[11px] text-amber-700">{t("chonNguoiCanNhacO")}</p>}
        </Row>
      </fieldset>
    </Section>
  );
}
