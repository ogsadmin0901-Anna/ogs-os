"use client";

import { Fragment, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, Crown, ExternalLink, List, Network, UserRound, Users } from "lucide-react";
import { EmployeeAvatar } from "@/components/hr/hr-ui";
import {
  buildPeopleTree,
  departmentMembers,
  departmentPathOf,
  expandableKeys,
  headcountRows,
  isHeadcountEmployee,
  type HeadcountRow,
  type OrgPeopleTree,
  type OrgTreeNode,
} from "@/lib/hr/org-model";
import type { OrgDepartment, OrgMember } from "@/lib/hr/queries";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Tab 4 Tổ chức (OGS-21 → OGS-420) — /hr/org. Hai chế độ xem:
// - Sơ đồ: cây người theo quản lý trực tiếp (Employee.managerId, D6): CEO → bộ phận → Manager → nhân viên, mở / gập từng nhánh; người chưa
//   có quản lý (hoặc vòng lặp quản lý, quản lý đã nghỉ / Bot) vào nhóm "Chưa có quản lý trực tiếp".
// - Danh sách: mỗi bộ phận 1 dòng — Headcount thực tế (chỉ phòng chính, không Bot), Budget headcount + Vị trí trống ("Chưa có data" — chưa có
//   nguồn), dòng Tổng. Mở dòng thấy người trong phòng, người kiêm nhiệm có nhãn và không được cộng.
// Bấm người / chức danh → khung bên (chức danh, bộ phận, quản lý, số người báo cáo, phạm vi phụ trách). Chỉ xem — không cấp quyền, không lương.

type View = "tree" | "list";
type TreeNode = OrgTreeNode<OrgMember>;
const NO_DEPT_ROW = "__none__";

export function OrgChart({
  departments,
  members,
  canManage,
}: {
  departments: OrgDepartment[];
  members: OrgMember[];
  canManage: boolean;
}) {
  const t = useTranslations("components.hr.orgChart");
  const [view, setView] = useState<View>("tree");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const panelRef = useRef<HTMLElement>(null);

  const people = useMemo(() => members.filter((m) => isHeadcountEmployee(m)), [members]);
  const tree = useMemo(() => buildPeopleTree(people, departments), [people, departments]);
  const list = useMemo(() => headcountRows(departments, people), [departments, people]);
  const deptById = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const peopleById = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);

  function select(id: string) {
    setSelectedId(id);
    // Màn hẹp: khung chi tiết nằm dưới → cuộn tới.
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches) {
      requestAnimationFrame(() => panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
  }

  const selected = selectedId ? (peopleById.get(selectedId) ?? null) : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label={t("cheDoXem")} className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
          {(
            [
              { key: "tree", label: t("soDo"), Icon: Network },
              { key: "list", label: t("danhSach"), Icon: List },
            ] as const
          ).map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setView(key)}
              aria-pressed={view === key}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors",
                view === key ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100",
              )}
            >
              <Icon className="size-3.5" aria-hidden /> {label}
            </button>
          ))}
        </div>
        <p className="text-[13px] text-slate-600">
          {t.rich("tongHeadcount", { count: list.total, b: (chunks) => <b className="font-semibold text-slate-900">{chunks}</b> })}
        </p>
      </div>

      {people.length === 0 && departments.length === 0 ? (
        <EmptyState canManage={canManage} />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          {view === "tree" ? (
            people.length === 0 ? (
              <EmptyState canManage={canManage} />
            ) : (
              <PeopleTree tree={tree} deptById={deptById} selectedId={selectedId} onSelect={select} />
            )
          ) : (
            <HeadcountList
              list={list}
              departments={departments}
              people={people}
              selectedId={selectedId}
              onSelect={select}
            />
          )}
          <section
            ref={panelRef}
            className="scroll-mt-4 rounded-xl border border-slate-200/70 bg-white p-4 lg:sticky lg:top-4"
            aria-label={t("khungChiTiet")}
          >
            {!selected ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <UserRound className="size-8 text-slate-300" aria-hidden />
                <p className="text-[13px] text-slate-500">{t("bamVaoNguoi")}</p>
              </div>
            ) : (
              <PersonPanel
                person={selected}
                peopleById={peopleById}
                deptById={deptById}
                managerId={tree.lines.managerOf.get(selected.id) ?? null}
                inCycle={tree.lines.cycleIds.has(selected.id)}
                reports={tree.lines.reportsOf.get(selected.id) ?? []}
                onSelect={select}
              />
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function EmptyState({ canManage }: { canManage: boolean }) {
  const t = useTranslations("components.hr.orgChart");
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-slate-200/70 bg-white px-4 py-14 text-center">
      <Users className="size-8 text-slate-300" aria-hidden />
      <p className="text-[13px] font-medium text-slate-600">{t("chuaCoHoSo")}</p>
      {canManage && (
        <Link href="/hr/employees" className="text-[12px] text-blue-600 hover:underline">
          {t("themHoSo")}
        </Link>
      )}
    </div>
  );
}

// ---------- Sơ đồ ----------

function defaultExpanded(roots: readonly TreeNode[], unmanaged: readonly TreeNode[]): Set<string> {
  // Mặc định thấy CEO → bộ phận → Manager: mở gốc + các nhóm bộ phận ngay dưới gốc; nhóm "Chưa có quản lý" mở tới từng người.
  const keys = new Set<string>(["u"]);
  for (const root of roots) {
    keys.add(root.key);
    for (const child of root.children) if (child.kind === "department") keys.add(child.key);
  }
  for (const group of unmanaged) keys.add(group.key);
  return keys;
}

function PeopleTree({
  tree,
  deptById,
  selectedId,
  onSelect,
}: {
  tree: OrgPeopleTree<OrgMember>;
  deptById: ReadonlyMap<string, OrgDepartment>;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const t = useTranslations("components.hr.orgChart");
  const [expanded, setExpanded] = useState<Set<string>>(() => defaultExpanded(tree.roots, tree.unmanaged));
  const allKeys = useMemo(() => ["u", ...expandableKeys([...tree.roots, ...tree.unmanaged])], [tree]);
  const unmanagedCount = useMemo(() => tree.unmanaged.reduce((sum, g) => sum + (g.kind === "department" ? g.count : 1), 0), [tree]);

  function toggle(key: string) {
    setExpanded((cur) => {
      const next = new Set(cur);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const deptName = (id: string | null) => (id ? (deptById.get(id)?.name ?? t("chuaCoBoPhan")) : t("chuaCoBoPhan"));

  const toggleButton = (key: string, label: string) => {
    const isOpen = expanded.has(key);
    return (
      <button
        type="button"
        onClick={() => toggle(key)}
        aria-expanded={isOpen}
        aria-label={`${isOpen ? t("gap") : t("mo")} ${label}`}
        className="mt-2 shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
      >
        <ChevronRight className={cn("size-4 transition-transform", isOpen && "rotate-90")} aria-hidden />
      </button>
    );
  };
  const spacer = <span className="mt-2 inline-block size-5 shrink-0" aria-hidden />;
  const childList = (nodes: readonly TreeNode[]) => (
    <ul className="ml-2.5 mt-1.5 space-y-1.5 border-l border-slate-200 pl-2 sm:ml-3 sm:pl-3">{nodes.map(renderNode)}</ul>
  );

  function renderNode(node: TreeNode) {
    const hasChildren = node.children.length > 0;
    const isOpen = expanded.has(node.key);
    if (node.kind === "department") {
      const name = deptName(node.departmentId);
      return (
        <li key={node.key}>
          <div className="flex items-start gap-1">
            {hasChildren ? toggleButton(node.key, name) : spacer}
            <button
              type="button"
              onClick={() => toggle(node.key)}
              className="mt-1 inline-flex min-w-0 items-center gap-2 rounded-md bg-slate-50 px-2 py-1 text-left text-[12px] font-semibold uppercase tracking-wide text-slate-600 hover:bg-slate-100"
            >
              <span className="truncate">{name}</span>
              <span className="shrink-0 font-normal normal-case tracking-normal text-slate-400">{t("nguoi", { memberCount: node.count })}</span>
            </button>
          </div>
          {hasChildren && isOpen && childList(node.children)}
        </li>
      );
    }
    const p = node.person;
    const isSelected = p.id === selectedId;
    return (
      <li key={node.key}>
        <div className="flex items-start gap-1">
          {hasChildren ? toggleButton(node.key, p.fullName) : spacer}
          <button
            type="button"
            onClick={() => onSelect(p.id)}
            aria-pressed={isSelected}
            className={cn(
              "flex w-60 min-w-0 shrink-0 items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors sm:w-72",
              isSelected ? "border-blue-300 bg-blue-50" : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50",
            )}
          >
            <EmployeeAvatar name={p.fullName} avatarUrl={p.avatarUrl} size="md" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold text-slate-900">{p.fullName}</span>
              <span className="block truncate text-[12px] text-slate-500">{p.jobTitleName ?? t("chuaCoChucDanh")}</span>
            </span>
            {node.reportCount > 0 && (
              <span
                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600"
                title={t("soNguoiBaoCaoAria", { count: node.reportCount })}
                aria-label={t("soNguoiBaoCaoAria", { count: node.reportCount })}
              >
                <Users className="size-3" aria-hidden /> {node.reportCount}
              </span>
            )}
          </button>
        </div>
        {hasChildren && isOpen && childList(node.children)}
      </li>
    );
  }

  return (
    <section className="min-w-0 rounded-xl border border-slate-200/70 bg-white p-3 sm:p-4" aria-label={t("cayNguoi")}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[14px] font-semibold text-slate-900">{t("cayNguoi")}</h2>
        {allKeys.length > 1 && (
          <div className="flex gap-1 text-[12px]">
            <button type="button" onClick={() => setExpanded(new Set(allKeys))} className="rounded px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800">
              {t("moTatCa")}
            </button>
            <button type="button" onClick={() => setExpanded(new Set())} className="rounded px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800">
              {t("gapTatCa")}
            </button>
          </div>
        )}
      </div>
      {/* Chỉ vùng cây cuộn ngang khi cây sâu — trang không tràn ngang. */}
      <div className="-mx-1 overflow-x-auto px-1 pb-1">
        <ul className="w-max min-w-full space-y-1.5">
          {tree.roots.map(renderNode)}
          {tree.unmanaged.length > 0 && (
            <li>
              <div className="flex items-start gap-1">
                {toggleButton("u", t("chuaCoQuanLy"))}
                <button
                  type="button"
                  onClick={() => toggle("u")}
                  className="mt-1 inline-flex items-center gap-2 rounded-md border border-dashed border-amber-300 bg-amber-50 px-2 py-1 text-left text-[13px] font-semibold text-amber-800 hover:bg-amber-100"
                >
                  {t("chuaCoQuanLy")}
                  <span className="font-normal text-amber-700">{t("nguoi", { memberCount: unmanagedCount })}</span>
                </button>
              </div>
              {expanded.has("u") && childList(tree.unmanaged)}
            </li>
          )}
        </ul>
      </div>
    </section>
  );
}

// ---------- Danh sách ----------

function HeadcountList({
  list,
  departments,
  people,
  selectedId,
  onSelect,
}: {
  list: { rows: HeadcountRow<OrgDepartment>[]; noDepartment: number; total: number };
  departments: readonly OrgDepartment[];
  people: readonly OrgMember[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const t = useTranslations("components.hr.orgChart");
  const tlOrgMemberRole = useTranslations("common.orgMemberRole");
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const headName = (head: { fullName: string; status: string }) =>
    head.status === "RESIGNED" ? t("daNghi", { name: head.fullName }) : head.fullName;

  function toggle(id: string) {
    setOpen((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const membersOf = (id: string) => {
    if (id !== NO_DEPT_ROW) {
      const dept = departments.find((d) => d.id === id);
      return departmentMembers(id, dept?.head?.id, people);
    }
    return people.filter((p) => !p.departmentId).map((p) => ({ ...p, role: "PRIMARY" as const, isHead: false }));
  };

  const noData = <span className="text-[12px] text-slate-400">{t("chuaCoData")}</span>;

  const memberRow = (id: string) => {
    const rows = membersOf(id);
    return (
      <tr className="bg-slate-50/60">
        <td colSpan={4} className="px-3 py-2">
          {rows.length === 0 ? (
            <p className="py-1 text-[12px] text-slate-400">{t("phongChuaCoThanhVien")}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {rows.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(m.id)}
                    aria-pressed={m.id === selectedId}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded px-1 py-1.5 text-left hover:bg-white",
                      m.id === selectedId && "bg-blue-50",
                    )}
                  >
                    <EmployeeAvatar name={m.fullName} avatarUrl={m.avatarUrl} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1 truncate text-[13px] font-medium text-slate-800">
                        {m.isHead && <Crown className="size-3 shrink-0 text-amber-500" aria-hidden />}
                        <span className="truncate">{m.fullName}</span>
                      </span>
                      <span className="block truncate text-[12px] text-slate-500">{m.jobTitleName ?? t("chuaCoChucDanh")}</span>
                    </span>
                    <span
                      className={cn(
                        "shrink-0 rounded px-1.5 py-0.5 text-[11px]",
                        m.role === "PRIMARY" ? "bg-blue-50 text-blue-700" : "bg-amber-50 text-amber-700",
                      )}
                    >
                      {tlOrgMemberRole(m.role)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </td>
      </tr>
    );
  };

  const rowHead = (id: string, name: string, depth: number, extra?: ReactNode) => {
    const isOpen = open.has(id);
    return (
      <th scope="row" className="px-3 py-2 text-left font-normal">
        <button
          type="button"
          onClick={() => toggle(id)}
          aria-expanded={isOpen}
          aria-label={`${isOpen ? t("gap") : t("mo")} ${name}`}
          className="flex min-w-0 items-start gap-1 text-left"
          style={{ paddingLeft: depth * 14 }}
        >
          <ChevronRight className={cn("mt-0.5 size-4 shrink-0 text-slate-400 transition-transform", isOpen && "rotate-90")} aria-hidden />
          <span className="min-w-0">
            <span className="block text-[13px] font-medium text-slate-900">{name}</span>
            {extra}
          </span>
        </button>
      </th>
    );
  };

  return (
    <section className="min-w-0 rounded-xl border border-slate-200/70 bg-white" aria-label={t("bangHeadcount")}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[22rem] text-[13px]">
          <thead>
            <tr className="border-b border-slate-100 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <th scope="col" className="px-3 py-2.5">{t("cotBoPhan")}</th>
              <th scope="col" className="px-3 py-2.5 text-right">{t("cotHeadcount")}</th>
              <th scope="col" className="px-3 py-2.5 text-right">{t("cotBudget")}</th>
              <th scope="col" className="px-3 py-2.5 text-right">{t("cotViTriTrong")}</th>
            </tr>
          </thead>
          <tbody>
            {list.rows.map(({ department: d, headcount }) => (
              <Fragment key={d.id}>
                <tr className="border-b border-slate-50 align-top">
                  {rowHead(
                    d.id,
                    d.name,
                    d.depth,
                    <>
                      {!d.isActive && (
                        <span className="mt-0.5 inline-block rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">{t("ngungSuDung")}</span>
                      )}
                      {d.head && (
                        <span className="mt-0.5 flex items-center gap-1 text-[12px] text-slate-500">
                          <Crown className="size-3 shrink-0 text-amber-500" aria-hidden />
                          <span className="truncate">{headName(d.head)}</span>
                        </span>
                      )}
                    </>,
                  )}
                  <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900">{headcount}</td>
                  <td className="px-3 py-2 text-right">{noData}</td>
                  <td className="px-3 py-2 text-right">{noData}</td>
                </tr>
                {open.has(d.id) && memberRow(d.id)}
              </Fragment>
            ))}
            {list.noDepartment > 0 && (
              <Fragment>
                <tr className="border-b border-slate-50 align-top">
                  {rowHead(NO_DEPT_ROW, t("chuaCoBoPhan"), 0)}
                  <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900">{list.noDepartment}</td>
                  <td className="px-3 py-2 text-right">{noData}</td>
                  <td className="px-3 py-2 text-right">{noData}</td>
                </tr>
                {open.has(NO_DEPT_ROW) && memberRow(NO_DEPT_ROW)}
              </Fragment>
            )}
          </tbody>
          <tfoot>
            <tr className="border-t border-slate-200 bg-slate-50">
              <th scope="row" className="px-3 py-2.5 text-left text-[13px] font-semibold text-slate-900">{t("tong")}</th>
              <td className="px-3 py-2.5 text-right font-bold tabular-nums text-slate-900">{list.total}</td>
              <td className="px-3 py-2.5 text-right">{noData}</td>
              <td className="px-3 py-2.5 text-right">{noData}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="border-t border-slate-100 px-3 py-2 text-[12px] text-slate-500">{t("ghiChuDanhSach")}</p>
    </section>
  );
}

// ---------- Khung bên ----------

function PersonPanel({
  person,
  peopleById,
  deptById,
  managerId,
  inCycle,
  reports,
  onSelect,
}: {
  person: OrgMember;
  peopleById: ReadonlyMap<string, OrgMember>;
  deptById: ReadonlyMap<string, OrgDepartment>;
  managerId: string | null;
  inCycle: boolean;
  reports: readonly string[];
  onSelect: (id: string) => void;
}) {
  const t = useTranslations("components.hr.orgChart");
  const tlAssignmentRole = useTranslations("common.assignmentRole");
  const manager = managerId ? (peopleById.get(managerId) ?? null) : null;
  const deptPath = (id: string) => (deptById.has(id) ? departmentPathOf(id, deptById) : null);
  const primary = person.departmentId ? deptPath(person.departmentId) : null;
  const secondary = person.secondaryDepartmentIds.map(deptPath).filter((x): x is string => !!x);
  const noData = <span className="text-slate-400">{t("chuaCoData")}</span>;

  const personChip = (p: OrgMember) => (
    <button
      key={p.id}
      type="button"
      onClick={() => onSelect(p.id)}
      className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-slate-200 bg-white py-0.5 pl-0.5 pr-2 text-[12px] text-slate-700 hover:border-blue-300 hover:text-blue-700"
    >
      <EmployeeAvatar name={p.fullName} avatarUrl={p.avatarUrl} size="sm" />
      <span className="truncate">{p.fullName}</span>
    </button>
  );

  const rows: { label: string; value: ReactNode }[] = [
    { label: t("chucDanh"), value: person.jobTitleName ?? noData },
    { label: t("boPhanChinh"), value: primary ?? noData },
    {
      label: t("kiemNhiem"),
      value: secondary.length ? (
        <span className="flex flex-wrap gap-1">
          {secondary.map((name) => (
            <span key={name} className="rounded bg-amber-50 px-1.5 py-0.5 text-[12px] text-amber-700">
              {name}
            </span>
          ))}
        </span>
      ) : (
        noData
      ),
    },
    {
      label: t("quanLyTrucTiep"),
      value: manager ? (
        personChip(manager)
      ) : (
        <span className="space-y-1">
          {noData}
          {inCycle && <span className="block text-[12px] text-amber-700">{t("vongLap")}</span>}
          {!inCycle && person.managerId && <span className="block text-[12px] text-slate-500">{t("quanLyKhongTinh")}</span>}
        </span>
      ),
    },
    {
      label: t("soNguoiBaoCao"),
      value: (
        <span className="space-y-1.5">
          <span className="block font-semibold tabular-nums text-slate-900">{reports.length}</span>
          {reports.length > 0 && (
            <span className="flex flex-wrap gap-1">
              {reports.map((id) => {
                const p = peopleById.get(id);
                return p ? personChip(p) : null;
              })}
            </span>
          )}
        </span>
      ),
    },
    {
      label: t("phamViPhuTrach"),
      value: person.assignments.length ? (
        <ul className="space-y-1">
          {person.assignments.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[13px]">
              <span className="font-medium text-slate-800">{a.channelName}</span>
              <span className="text-slate-400">·</span>
              <span className="text-slate-700">{a.industryName ?? t("tatCaNganh")}</span>
              {a.scopeName && (
                <>
                  <span className="text-slate-400">·</span>
                  <span className="text-slate-700">{a.scopeName}</span>
                </>
              )}
              <span className={cn("rounded px-1.5 py-0.5 text-[11px]", a.role === "OWNER" ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-600")}>
                {tlAssignmentRole(a.role)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        noData
      ),
    },
  ];

  return (
    <div>
      <div className="mb-3 flex items-center gap-3 border-b border-slate-100 pb-3">
        <EmployeeAvatar name={person.fullName} avatarUrl={person.avatarUrl} size="md" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[15px] font-semibold text-slate-900">{person.fullName}</h2>
          {person.code && <p className="text-[12px] text-slate-400">{person.code}</p>}
        </div>
        <Link
          href={`/hr/employees/${person.id}`}
          className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[12px] text-blue-600 hover:bg-blue-50"
        >
          {t("xemHoSo")} <ExternalLink className="size-3" aria-hidden />
        </Link>
      </div>
      <dl className="space-y-3">
        {rows.map((row) => (
          <div key={row.label}>
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{row.label}</dt>
            <dd className="mt-0.5 text-[13px] text-slate-800">{row.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
