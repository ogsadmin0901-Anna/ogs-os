"use client";

import { useMemo, useRef, useState } from "react";
import { MultiSelectMenu, type MultiSelectOption } from "@/components/filters/multi-select-menu";
import { UserAvatar } from "@/components/ui/user-avatar";
import { FreelancerAvatar, FreelancerChip, FreelancerFormDialog } from "@/components/freelancers/freelancer-ui";
import { useFreelancerDirectory } from "@/components/freelancers/use-freelancer-directory";
import { freelancerChoices, freelancerContactLine, upsertFreelancer, type FreelancerView } from "@/lib/freelancers/freelancer-model";
import { PresenceDot } from "@/components/users/online-dot";
import { useTranslations } from "next-intl";

type Person = { id: string; name: string; avatarUrl?: string | null };

/** Giá trị lựa chọn freelancer trong menu (tách khỏi id người dùng). */
const FL = "fl:";
const isFl = (v: string) => v.startsWith(FL);

/**
 * Chọn nhiều người (người phối hợp / nhắc ai — OGS-35). Đóng menu mới lưu (1 lần gọi máy chủ).
 * OGS-145 — có `freelancerIds` (ô Người phối hợp): thêm nhóm "Freelancer" (danh bạ dùng chung, chỉ freelancer đang dùng + freelancer đã
 * gắn), nút "+ Thêm freelancer" (thêm xong chọn luôn), nút "Sửa" cho người tạo / Admin. `onSave(ids, freelancerIds)` trả cả 2 danh sách.
 * `knownPeople`: người đang được chọn nhưng không còn trong danh sách chọn (vd Agent đã gán ở space không phải OGS) — vẫn hiện, gỡ được.
 */
export function PeopleMultiField({ label, value, members, onSave, disabled = false, placeholder: placeholderProp, freelancerIds, knownFreelancers, knownPeople }: {
  label: string;
  value: readonly string[];
  members: readonly Person[];
  onSave: (ids: string[], freelancerIds: string[]) => void;
  disabled?: boolean;
  placeholder?: string;
  /** Có → bật nhóm Freelancer (chỉ ô Người phối hợp). */
  freelancerIds?: readonly string[];
  /** Freelancer đang gắn trên việc (máy chủ gửi kèm việc) — hiện tên ngay, kể cả trước khi danh bạ tải xong / đã ẩn. */
  knownFreelancers?: readonly FreelancerView[];
  knownPeople?: readonly Person[];
}) {
  const t = useTranslations("components.spaces.taskFields.peopleMultiField");
  const placeholder = placeholderProp ?? t("chuaChon");
  const withFreelancers = freelancerIds !== undefined;
  const flValue = useMemo(() => freelancerIds ?? [], [freelancerIds]);
  const directory = useFreelancerDirectory(withFreelancers);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[]>([]);
  const [form, setForm] = useState<{ editing: FreelancerView | null } | null>(null);

  // Người chọn được = thành viên + người đang được chọn mà không còn trong danh sách (giữ để còn gỡ).
  const people = useMemo(() => {
    const ids = new Set(members.map((m) => m.id));
    return [...members, ...(knownPeople ?? []).filter((p) => value.includes(p.id) && !ids.has(p.id))];
  }, [members, knownPeople, value]);
  const byId = useMemo(() => new Map(people.map((m) => [m.id, m])), [people]);
  // Danh bạ đã tải + freelancer máy chủ gửi kèm việc (danh bạ thắng — bản mới hơn sau khi sửa).
  const freelancers = useMemo(() => {
    let list: FreelancerView[] = [...(knownFreelancers ?? [])];
    for (const f of directory.list) list = upsertFreelancer(list, f);
    return list;
  }, [knownFreelancers, directory.list]);
  const flById = useMemo(() => new Map(freelancers.map((f) => [f.id, f])), [freelancers]);

  const selectedNow = open ? draft : [...value, ...flValue.map((id) => FL + id)];
  const options = useMemo<MultiSelectOption[]>(() => {
    const memberGroup = withFreelancers ? t("thanhVien") : undefined;
    const personOptions: MultiSelectOption[] = people.map((m) => ({
      value: m.id, label: m.name, group: memberGroup,
      leading: (
        <UserAvatar name={m.name} avatarUrl={m.avatarUrl} className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-400 text-[8px] font-bold text-white">
          <PresenceDot userId={m.id} size="sm" />
        </UserAvatar>
      ),
    }));
    if (!withFreelancers) return personOptions;
    const chosen = (open ? draft : flValue.map((id) => FL + id)).filter(isFl).map((v) => v.slice(FL.length));
    const flOptions: MultiSelectOption[] = freelancerChoices(freelancers, [...chosen, ...flValue]).map((f) => ({
      value: FL + f.id,
      label: f.archived ? `${f.name} (${t("daAn")})` : f.name,
      group: t("freelancer"),
      hint: freelancerContactLine(f) || undefined,
      leading: <FreelancerAvatar name={f.name} />,
      trailing: f.canManage ? (
        <button type="button" data-freelancer-edit onClick={() => editFreelancer(f)}
          className="rounded px-1.5 py-0.5 text-[11px] font-medium text-blue-700 hover:bg-blue-50">
          {t("sua")}
        </button>
      ) : undefined,
    }));
    return [...personOptions, ...flOptions];
    // editFreelancer chỉ đóng menu + mở form (không phụ thuộc giá trị render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [people, withFreelancers, freelancers, flValue, open, draft, t]);

  const shownPeople = selectedNow.filter((v) => !isFl(v)).map((id) => byId.get(id)).filter((p): p is Person => !!p);
  const shownFreelancers = selectedNow.filter(isFl).map((v) => flById.get(v.slice(FL.length))).filter((f): f is FreelancerView => !!f);

  function split(values: readonly string[]): [string[], string[]] {
    return [values.filter((v) => !isFl(v)), values.filter(isFl).map((v) => v.slice(FL.length))];
  }

  function openMenu() {
    setDraft([...value, ...flValue.map((id) => FL + id)]);
    setOpen(true);
    if (withFreelancers && directory.status === "error") directory.retry();
  }
  /** Đóng menu: có đổi → lưu 1 lần. Trả 2 danh sách sau khi đóng (để thêm freelancer mới nối tiếp). */
  function close(returnFocus: boolean): [string[], string[]] {
    setOpen(false);
    if (returnFocus) anchorRef.current?.focus();
    const [ids, fls] = split(draft);
    const same = ids.length === value.length && ids.every((id) => value.includes(id))
      && fls.length === flValue.length && fls.every((id) => flValue.includes(id));
    if (!same) onSave(ids, fls);
    return [ids, fls];
  }

  const [afterClose, setAfterClose] = useState<[string[], string[]] | null>(null);
  function addFreelancer() {
    setAfterClose(close(false));
    setForm({ editing: null });
  }
  function editFreelancer(f: FreelancerView) {
    setAfterClose(close(false));
    setForm({ editing: f });
  }

  return (
    <>
      <button ref={anchorRef} type="button" disabled={disabled} onClick={openMenu} aria-label={label}
        className="flex min-h-9 w-full flex-wrap items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-left text-[12px] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60">
        {shownPeople.length === 0 && shownFreelancers.length === 0 ? <span className="text-slate-400">{placeholder}</span> : (
          <>
            {shownPeople.map((p) => (
              <span key={p.id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">
                <UserAvatar name={p.name} avatarUrl={p.avatarUrl} className="flex h-4 w-4 items-center justify-center rounded-full bg-slate-400 text-[7px] font-bold text-white">
                  <PresenceDot userId={p.id} size="sm" />
                </UserAvatar>
                {p.name}
              </span>
            ))}
            {shownFreelancers.map((f) => <FreelancerChip key={f.id} freelancer={f} />)}
          </>
        )}
      </button>
      <MultiSelectMenu open={open} anchorRef={anchorRef} options={options} selected={draft} label={label}
        searchPlaceholder={withFreelancers ? t("timNguoiFreelancer") : t("timNguoi")} emptyText={t("spaceChuaCoThanhVien")}
        onToggle={(id) => setDraft((d) => (d.includes(id) ? d.filter((x) => x !== id) : [...d, id]))}
        onClear={() => setDraft([])}
        footerAction={withFreelancers && !disabled ? { label: t("themFreelancer"), onClick: addFreelancer } : undefined}
        onClose={close} />
      {withFreelancers && (
        <FreelancerFormDialog open={form !== null} editing={form?.editing}
          onClose={() => setForm(null)}
          onSaved={(saved, mode) => {
            directory.upsert(saved);
            // Thêm mới → chọn luôn (nối vào danh sách vừa lưu khi đóng menu).
            if (mode !== "created") return;
            const [ids, fls] = afterClose ?? [[...value], [...flValue]];
            if (!fls.includes(saved.id)) onSave(ids, [...fls, saved.id]);
          }} />
      )}
    </>
  );
}
