"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Lock, Plus, Star, UserPlus, X } from "lucide-react";
import { MenuLayoutEditor } from "@/components/menu/menu-layout-editor";
import { MenuIcon } from "@/components/menu/menu-icon";
import { GoalModal, ModalField, MODAL_INPUT, BTN_PRIMARY, BTN_SECONDARY, BTN_DANGER_GHOST } from "@/components/goals/goal-modal";
import { CustomSelect } from "@/components/custom-select";
import { MultiSelectMenu } from "@/components/filters/multi-select-menu";
import { OptionAvatar, personOption } from "@/components/ui/person-option";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Switch } from "@/components/ui/switch";
import { actionErrorMessage } from "@/lib/action-error";
import { resolveMenu, type MenuLayout } from "@/lib/menu/menu-layout";
import {
  createMenuProfile,
  deleteMenuProfile,
  reapplyMenuProfile,
  setMenuProfileMembers,
  updateMenuProfile,
} from "@/actions/menus";
import { useTranslations } from "next-intl";

// Màn admin Left Menu (QMSDEV-14): danh sách profile bên trái, sửa profile đang chọn bên phải.

export interface AdminMenuProfile {
  id: string;
  name: string;
  description: string | null;
  isDefault: boolean;
  locked: boolean;
  items: MenuLayout;
  memberIds: string[];
}
interface AdminUser {
  id: string;
  name: string;
  avatarUrl: string | null;
  menuProfileId: string | null;
}

export function MenuProfilesAdmin({ profiles, users, personalUserIds }: {
  profiles: AdminMenuProfile[];
  users: AdminUser[];
  personalUserIds: string[];
}) {
  const t = useTranslations("components.menu.menuProfilesAdmin");
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<string | null>(profiles[0]?.id ?? null);
  const [creating, setCreating] = useState(false);
  const selected = profiles.find((p) => p.id === selectedId) ?? profiles[0] ?? null;
  const personal = useMemo(() => new Set(personalUserIds), [personalUserIds]);
  const unassigned = users.filter((u) => !u.menuProfileId).length;

  const personalCount = (p: AdminMenuProfile) =>
    users.filter((u) => personal.has(u.id) && (u.menuProfileId === p.id || (p.isDefault && !u.menuProfileId))).length;

  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
      <aside className="space-y-2">
        <button type="button" onClick={() => setCreating(true)} className={`${BTN_PRIMARY} w-full gap-1.5`}>
          <Plus className="h-4 w-4" /> {t("taoProfile")}
        </button>
        <ul className="space-y-1" aria-label={t("profileMenu")}>
          {profiles.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => setSelectedId(p.id)} aria-current={selected?.id === p.id ? "true" : undefined}
                className={`w-full rounded-lg border px-3 py-2 text-left transition-colors ${selected?.id === p.id ? "border-blue-300 bg-blue-50" : "border-slate-200 bg-white hover:bg-slate-50"}`}>
                <div className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-800">
                  <span className="min-w-0 truncate">{p.name}</span>
                  {p.isDefault && <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" aria-label={t("macDinh")} />}
                  {p.locked && <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-label={t("daKhoa")} />}
                </div>
                <div className="text-[12px] text-slate-500">
                  {t("nguoi", { length: p.memberIds.length, value: p.isDefault && unassigned ? t("chuaGan", { unassigned }) : "" })}
                </div>
              </button>
            </li>
          ))}
        </ul>
        {profiles.length === 0 && (
          <p className="rounded-lg border border-dashed border-slate-300 p-3 text-[12px] text-slate-500">
            {t("chuaCoProfileNaoMoi")}
          </p>
        )}
        <p className="px-1 text-[11px] leading-relaxed text-slate-500">
          <Star className="mr-0.5 inline h-3 w-3 fill-amber-400 text-amber-400" /> {t("macDinhApDungCho")}
        </p>
      </aside>

      {selected ? (
        <ProfileEditor key={selected.id} profile={selected} profiles={profiles} users={users} personalCount={personalCount(selected)}
          onDeleted={() => { setSelectedId(null); router.refresh(); }} />
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-[13px] text-slate-500">{t("taoProfileDauTienDe")}</div>
      )}

      {creating && (
        <CreateProfileModal profiles={profiles} isFirst={profiles.length === 0} onClose={() => setCreating(false)}
          onCreated={(id) => { setCreating(false); setSelectedId(id); router.refresh(); }} />
      )}
    </div>
  );
}

function CreateProfileModal({ profiles, isFirst, onClose, onCreated }: {
  profiles: AdminMenuProfile[];
  isFirst: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const t = useTranslations("components.menu.menuProfilesAdmin");
  const [name, setName] = useState("");
  const [copyFrom, setCopyFrom] = useState("");
  const [pending, startTransition] = useTransition();
  const submit = () =>
    startTransition(async () => {
      try {
        const { id } = await createMenuProfile({ name, copyFromId: copyFrom || null, isDefault: isFirst });
        toast.success(t("daTaoProfile"));
        onCreated(id);
      } catch (e) {
        toast.error(actionErrorMessage(e, t("khongTaoDuocProfile")));
      }
    });
  return (
    <GoalModal open title={t("taoProfileMenu")} onClose={onClose}
      footer={<>
        <div className="flex-1" />
        <button type="button" className={BTN_SECONDARY} onClick={onClose}>{t("huy")}</button>
        <button type="submit" form="create-menu-profile" className={BTN_PRIMARY} disabled={pending || !name.trim()}>{pending ? t("dangTao") : t("tao")}</button>
      </>}>
      <form id="create-menu-profile" className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <ModalField label={t("tenProfile")} htmlFor="menu-profile-name" required>
          <input id="menu-profile-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder={t("vDSaleKeToanDev")} className={MODAL_INPUT} />
        </ModalField>
        <ModalField label={t("batDauTu")} labelId="menu-profile-copy">
          <CustomSelect aria-labelledby="menu-profile-copy" value={copyFrom} onChange={setCopyFrom}
            options={[{ value: "", label: t("menuMacDinhCuaHe") }, ...profiles.map((p) => ({ value: p.id, label: t("saoChep", { name: p.name }) }))]} />
        </ModalField>
        {isFirst && <p className="text-[12px] text-slate-500">{t("profileDauTienSeLa")}</p>}
      </form>
    </GoalModal>
  );
}

function ProfileEditor({ profile, profiles, users, personalCount, onDeleted }: {
  profile: AdminMenuProfile;
  profiles: AdminMenuProfile[];
  users: AdminUser[];
  personalCount: number;
  onDeleted: () => void;
}) {
  const t = useTranslations("components.menu.menuProfilesAdmin");
  const router = useRouter();
  const [name, setName] = useState(profile.name);
  const [description, setDescription] = useState(profile.description ?? "");
  const [isDefault, setIsDefault] = useState(profile.isDefault);
  const [locked, setLocked] = useState(profile.locked);
  const [items, setItems] = useState<MenuLayout>(profile.items);
  const [members, setMembers] = useState<string[]>(profile.memberIds);
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLButtonElement>(null);
  const [confirm, setConfirm] = useState<"delete" | "reapply" | null>(null);
  const [pending, startTransition] = useTransition();

  const profileName = useMemo(() => new Map(profiles.map((p) => [p.id, p.name])), [profiles]);
  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const memberOptions = useMemo(
    () => users.map((u) => personOption(u, u.menuProfileId && u.menuProfileId !== profile.id ? t("dangO", { name: u.name, value: profileName.get(u.menuProfileId) ?? "?" }) : u.name)),
    [users, profile.id, t, profileName],
  );
  const preview = useMemo(() => resolveMenu(items, () => true), [items]);
  const membersChanged = members.length !== profile.memberIds.length || members.some((m) => !profile.memberIds.includes(m));

  const save = () =>
    startTransition(async () => {
      try {
        await updateMenuProfile({ id: profile.id, name, description, isDefault, locked, items });
        if (membersChanged) await setMenuProfileMembers({ id: profile.id, userIds: members });
        toast.success(t("daLuuProfile"));
        router.refresh();
      } catch (e) {
        toast.error(actionErrorMessage(e, t("khongLuuDuocProfile")));
      }
    });
  const runConfirm = () =>
    startTransition(async () => {
      try {
        if (confirm === "delete") {
          await deleteMenuProfile(profile.id);
          toast.success(t("daXoaProfile"));
          setConfirm(null);
          onDeleted();
        } else {
          const { count } = await reapplyMenuProfile(profile.id);
          toast.success(count ? t("daBoMenuCaNhan", { count }) : t("khongAiDangDungMenu"));
          setConfirm(null);
          router.refresh();
        }
      } catch (e) {
        toast.error(actionErrorMessage(e, t("thaoTacKhongThanhCong")));
      }
    });

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5" aria-label={t("profile", { name: profile.name })}>
      <div className="grid gap-3 sm:grid-cols-2">
        <ModalField label={t("tenProfile")} htmlFor="mp-name" required>
          <input id="mp-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} className={MODAL_INPUT} />
        </ModalField>
        <ModalField label={t("moTa")} htmlFor="mp-desc">
          <input id="mp-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} placeholder={t("ghiChuChoAdmin")} className={MODAL_INPUT} />
        </ModalField>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <label className="flex items-center gap-2 text-[13px] text-slate-700">
          <Switch checked={isDefault} onChange={setIsDefault} aria-label={t("profileMacDinh")} />
          {t("macDinh")} <span className="text-[12px] text-slate-500">{t("choNguoiChuaDuocGan")}</span>
        </label>
        <label className="flex items-center gap-2 text-[13px] text-slate-700">
          <Switch checked={locked} onChange={setLocked} aria-label={t("khoaProfile")} />
          {t("khoa")} <span className="text-[12px] text-slate-500">{t("nguoiDungKhongTuSua")}</span>
        </label>
      </div>

      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <h2 className="text-[13px] font-semibold text-slate-700">{t("nguoiTheoProfile", { length: members.length })}</h2>
          <button ref={pickerRef} type="button" onClick={() => setPickerOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={pickerOpen}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 px-2 text-[12px] font-medium text-slate-600 hover:bg-slate-50">
            <UserPlus className="h-3.5 w-3.5" /> {t("chonNguoi")}
          </button>
          <MultiSelectMenu open={pickerOpen} anchorRef={pickerRef} options={memberOptions} selected={members} label={t("nguoiTheoProfile2")}
            searchPlaceholder={t("timNguoi")} minWidth={320}
            onToggle={(id) => setMembers((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]))}
            onClear={() => setMembers([])} onClose={(ret) => { setPickerOpen(false); if (ret) pickerRef.current?.focus(); }} />
        </div>
        {members.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5">
            {members.map((id) => {
              const u = userById.get(id);
              if (!u) return null;
              return (
                <li key={id} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 py-0.5 pl-0.5 pr-1 text-[12px] text-slate-700">
                  <OptionAvatar name={u.name} avatarUrl={u.avatarUrl} />
                  {u.name}
                  <button type="button" onClick={() => setMembers((m) => m.filter((x) => x !== id))} aria-label={t("boKhoiProfile", { name: u.name })}
                    className="rounded-full p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"><X className="h-3 w-3" /></button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-[12px] text-slate-500">{isDefault ? t("chuaGanRiengAiProfile") : t("chuaCoAiTheoProfile")}</p>
        )}
        <p className="text-[11px] text-slate-500">{t("moiNguoiTheoToiDa")}</p>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_240px]">
        <div className="space-y-2">
          <h2 className="text-[13px] font-semibold text-slate-700">{t("boCucMenu")}</h2>
          <MenuLayoutEditor value={items} onChange={setItems} />
        </div>
        <div className="space-y-2">
          <h2 className="text-[13px] font-semibold text-slate-700">{t("xemTruoc")}</h2>
          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-2" aria-label={t("xemTruocMenu")}>
            {preview.map((s, si) => (
              <div key={s.id} className={si > 0 ? "mt-2" : ""}>
                {s.label && <div className="px-2 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">{s.label}</div>}
                {s.items.map((it) => (
                  <div key={it.id} className="flex items-center gap-2 rounded px-2 py-1 text-[12px] text-slate-700">
                    <MenuIcon name={it.icon} className="h-4 w-4 shrink-0" />
                    <span className="min-w-0 truncate">{it.label}</span>
                    {it.newTab && <span className="ml-auto text-[10px] text-slate-400" aria-label={t("moTabMoi")}>↗</span>}
                  </div>
                ))}
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-500">{t("moiNguoiChiThayTrang")}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
        <button type="button" onClick={save} disabled={pending || !name.trim()} className={BTN_PRIMARY}>{pending ? t("dangLuu") : t("luuProfile")}</button>
        <button type="button" onClick={() => setConfirm("reapply")} disabled={pending} className={BTN_SECONDARY}
          title={t("boMenuCaNhanCua")}>
          {t("apDungLaiChoTat", { value: personalCount ? t("dangDungMenuRieng", { personalCount }) : "" })}
        </button>
        <div className="flex-1" />
        <button type="button" onClick={() => setConfirm("delete")} disabled={pending} className={BTN_DANGER_GHOST}>{t("xoaProfile")}</button>
      </div>

      <ConfirmDialog open={confirm !== null}
        title={confirm === "delete" ? t("xoaProfile2", { name: profile.name }) : t("apDungLaiChoTat2")}
        description={confirm === "delete"
          ? t("nguoiTheoProfileNaySe")
          : t("menuTuSapXepCua", { personalCount })}
        confirmLabel={confirm === "delete" ? t("xoa") : t("apDungLai")} cancelLabel={t("huy")} variant={confirm === "delete" ? "danger" : "default"}
        busy={pending} onConfirm={runConfirm} onCancel={() => setConfirm(null)} />
    </section>
  );
}
