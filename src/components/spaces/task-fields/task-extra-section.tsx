"use client";

import { useState } from "react";
import { CustomSelect } from "@/components/custom-select";
import { PanelSection as Section } from "@/components/panel/panel-kit";
import { PeopleMultiField } from "@/components/spaces/task-fields/people-multi-field";
import { LinksField } from "@/components/spaces/task-fields/links-field";
import { fromVnLocalInput, toVnLocalInput } from "@/lib/vn-datetime-input";

type Person = { id: string; name: string; avatarUrl?: string | null };

/** Dữ liệu task mới (OGS-35) đọc từ work item. */
export interface TaskExtraValues {
  collaboratorIds?: string[] | null;
  reviewerId?: string | null;
  inputLinks?: string[] | null;
  resultLinks?: string[] | null;
  blockedReason?: string | null;
  remindUserIds?: string[] | null;
  remindAt?: Date | string | null;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[120px_minmax(0,1fr)] items-start gap-3 py-1.5">
      <span className="pt-2 text-[12px] font-medium text-slate-500">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/**
 * Mục "Phối hợp & kết quả" của panel việc (OGS-35): người phối hợp, người duyệt, link đầu vào / kết quả, nhắc ai / lúc nào (GMT+7),
 * lý do bị chặn (khi Bị chặn). Mỗi ô lưu ngay (autoSave của panel — lỗi máy chủ hiện toast, ô trả về giá trị cũ).
 */
export function TaskExtraSection({ item, status, members, readOnly, autoSave, onEditBlockedReason }: {
  item: TaskExtraValues;
  status: string;
  members: readonly Person[];
  readOnly: boolean;
  autoSave: (patch: Record<string, unknown>, revert?: () => void) => Promise<void>;
  /** Sửa lý do bị chặn (mở hộp nhập lý do của panel). */
  onEditBlockedReason: () => void;
}) {
  const [collaboratorIds, setCollaboratorIds] = useState<string[]>(item.collaboratorIds ?? []);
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
    <Section title="Phối hợp & kết quả">
      <fieldset disabled={readOnly} className="min-w-0">
        {status === "BLOCKED" && (
          <Row label="Lý do bị chặn">
            <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-[12px] text-red-800">
              <span className="min-w-0 flex-1 whitespace-pre-line">{item.blockedReason || "—"}</span>
              {!readOnly && <button type="button" onClick={onEditBlockedReason} className="shrink-0 font-medium text-red-700 hover:underline">Sửa</button>}
            </div>
          </Row>
        )}
        <Row label="Người phối hợp">
          <PeopleMultiField label="Người phối hợp" value={collaboratorIds} members={members} disabled={readOnly}
            onSave={(ids) => save(ids, collaboratorIds, setCollaboratorIds, { collaboratorIds: ids })} />
        </Row>
        <Row label="Người duyệt">
          <CustomSelect value={reviewerId} placeholder="Chưa chọn" size="sm"
            onChange={(v) => save(v, reviewerId, setReviewerId, { reviewerId: v || null })}
            options={[{ value: "", label: "Chưa chọn" }, ...members.map((m) => ({ value: m.id, label: m.name }))]} />
        </Row>
        <Row label="Link đầu vào">
          <LinksField label="Link đầu vào" value={inputLinks} disabled={readOnly}
            onSave={(links) => save(links, inputLinks, setInputLinks, { inputLinks: links })} />
        </Row>
        <Row label="Link kết quả">
          <LinksField label="Link kết quả" value={resultLinks} disabled={readOnly}
            onSave={(links) => save(links, resultLinks, setResultLinks, { resultLinks: links })} />
        </Row>
        <Row label="Nhắc ai">
          <PeopleMultiField label="Nhắc ai" value={remindUserIds} members={members} disabled={readOnly}
            onSave={(ids) => save(ids, remindUserIds, setRemindUserIds, { remindUserIds: ids })} />
        </Row>
        <Row label="Nhắc lúc (GMT+7)">
          <input type="datetime-local" value={remindAt} aria-label="Nhắc lúc (giờ Việt Nam)"
            onChange={(e) => setRemindAt(e.target.value)}
            onBlur={(e) => {
              const next = e.target.value;
              const prev = toVnLocalInput(item.remindAt);
              if (next === prev) return;
              save(next, prev, setRemindAt, { remindAt: next ? fromVnLocalInput(next) : null });
            }}
            className="h-9 w-full rounded-md border border-slate-200 px-2 text-[12px] focus:outline-none focus:ring-1 focus:ring-blue-400" />
          {remindAt && remindUserIds.length === 0 && <p className="mt-1 text-[11px] text-amber-700">Chọn người cần nhắc ở ô “Nhắc ai”.</p>}
        </Row>
      </fieldset>
    </Section>
  );
}
