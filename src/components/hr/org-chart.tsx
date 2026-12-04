"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronRight, Crown, Network, Users } from "lucide-react";
import { EmployeeAvatar } from "@/components/hr/hr-ui";
import { buildForest, departmentMembers, departmentPathOf, headLabel, MEMBER_ROLE_LABEL, type ForestNode } from "@/lib/hr/org-model";
import type { OrgDepartment, OrgMember } from "@/lib/hr/queries";
import { cn } from "@/lib/utils";

// Sơ đồ tổ chức (OGS-21) — /hr/org. Cây phòng ban mở / gập (mặc định mở cấp 1), mỗi nút: tên, Trưởng phòng, số người. Bấm phòng →
// danh sách thành viên (Trưởng phòng đứng đầu, nhãn Chính / Kiêm nhiệm). Chỉ xem — sửa ở Danh mục / hồ sơ NV (hr.manage).

type Node = ForestNode<OrgDepartment>;

export function OrgChart({
  departments,
  members,
  canManage,
}: {
  departments: OrgDepartment[];
  members: OrgMember[];
  canManage: boolean;
}) {
  const forest = useMemo(() => buildForest(departments), [departments]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(forest.filter((n) => n.children.length).map((n) => n.id)));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const panelRef = useRef<HTMLElement>(null);

  const nodesById = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const allParentIds = useMemo(() => departments.filter((d) => departments.some((c) => c.parentId === d.id)).map((d) => d.id), [departments]);
  const selected = selectedId ? (nodesById.get(selectedId) ?? null) : null;
  const selectedMembers = useMemo(
    () => (selected ? departmentMembers(selected.id, selected.head?.id, members) : []),
    [members, selected],
  );

  function toggle(id: string) {
    setExpanded((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function select(id: string) {
    setSelectedId(id);
    // Màn hẹp: bảng thành viên nằm dưới cây → cuộn tới.
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches) {
      requestAnimationFrame(() => panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
  }

  if (departments.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-xl border border-slate-200/70 bg-white px-4 py-14 text-center">
        <Network className="size-8 text-slate-300" aria-hidden />
        <p className="text-[13px] font-medium text-slate-600">Chưa có phòng ban</p>
        {canManage && (
          <Link href="/hr/catalog" className="text-[12px] text-blue-600 hover:underline">
            Thêm phòng ban ở Danh mục
          </Link>
        )}
      </div>
    );
  }

  const renderNode = (node: Node) => {
    const hasChildren = node.children.length > 0;
    const isOpen = expanded.has(node.id);
    const isSelected = node.id === selectedId;
    return (
      <li key={node.id}>
        <div className="flex items-start gap-1">
          {hasChildren ? (
            <button
              type="button"
              onClick={() => toggle(node.id)}
              aria-expanded={isOpen}
              aria-label={`${isOpen ? "Gập" : "Mở"} ${node.name}`}
              className="mt-2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <ChevronRight className={cn("size-4 transition-transform", isOpen && "rotate-90")} aria-hidden />
            </button>
          ) : (
            <span className="mt-2 inline-block size-5 shrink-0" aria-hidden />
          )}
          <button
            type="button"
            onClick={() => select(node.id)}
            aria-pressed={isSelected}
            className={cn(
              "flex min-w-0 flex-1 items-start justify-between gap-3 rounded-lg border px-3 py-2 text-left transition-colors",
              isSelected ? "border-blue-300 bg-blue-50" : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50",
            )}
          >
            <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-1.5">
                <span className={cn("text-[13px] font-semibold", node.isActive ? "text-slate-900" : "text-slate-400")}>{node.name}</span>
                {!node.isActive && (
                  <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">Ngừng sử dụng</span>
                )}
              </span>
              <span className={cn("mt-0.5 flex items-center gap-1 text-[12px]", node.head ? "text-slate-600" : "text-slate-400")}>
                <Crown className={cn("size-3 shrink-0", node.head ? "text-amber-500" : "text-slate-300")} aria-hidden />
                <span className="truncate">{headLabel(node.head)}</span>
              </span>
            </span>
            <span
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600"
              aria-label={`${node.memberCount} người`}
            >
              <Users className="size-3" aria-hidden /> {node.memberCount}
            </span>
          </button>
        </div>
        {hasChildren && isOpen && (
          <ul className="ml-3 mt-1.5 space-y-1.5 border-l border-slate-200 pl-3">{node.children.map(renderNode)}</ul>
        )}
      </li>
    );
  };

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className="rounded-xl border border-slate-200/70 bg-white p-4" aria-label="Cây phòng ban">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[14px] font-semibold text-slate-900">
            Phòng ban <span className="text-[12px] font-normal text-slate-400">{departments.length}</span>
          </h2>
          {allParentIds.length > 0 && (
            <div className="flex gap-1 text-[12px]">
              <button type="button" onClick={() => setExpanded(new Set(allParentIds))} className="rounded px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800">
                Mở tất cả
              </button>
              <button type="button" onClick={() => setExpanded(new Set())} className="rounded px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800">
                Gập tất cả
              </button>
            </div>
          )}
        </div>
        <ul className="space-y-1.5">{forest.map(renderNode)}</ul>
      </section>

      <section ref={panelRef} className="scroll-mt-4 rounded-xl border border-slate-200/70 bg-white p-4 lg:sticky lg:top-4" aria-label="Thành viên của phòng">
        {!selected ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <Users className="size-8 text-slate-300" aria-hidden />
            <p className="text-[13px] text-slate-500">Bấm vào một phòng để xem thành viên</p>
          </div>
        ) : (
          <>
            <div className="mb-3 border-b border-slate-100 pb-3">
              <h2 className="text-[15px] font-semibold text-slate-900">{selected.name}</h2>
              {selected.parentId && <p className="text-[12px] text-slate-400">{departmentPathOf(selected.id, nodesById)}</p>}
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <Crown className={cn("size-3", selected.head ? "text-amber-500" : "text-slate-300")} aria-hidden />
                  {selected.head ? `Trưởng phòng: ${headLabel(selected.head)}` : headLabel(null)}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Users className="size-3 text-slate-400" aria-hidden /> {selectedMembers.length} người
                </span>
              </p>
            </div>
            {selectedMembers.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-slate-400">Phòng chưa có thành viên</p>
            ) : (
              <ul className="divide-y divide-slate-50">
                {selectedMembers.map((m) => (
                  <li key={m.id} className="flex items-center gap-3 py-2">
                    <EmployeeAvatar name={m.fullName} avatarUrl={m.avatarUrl} size="sm" />
                    <div className="min-w-0 flex-1">
                      <Link href={`/hr/employees/${m.id}`} className="block truncate text-[13px] font-medium text-slate-900 hover:text-blue-700">
                        {m.fullName}
                      </Link>
                      <p className="truncate text-[12px] text-slate-500">{m.jobTitleName ?? "Chưa có chức danh"}</p>
                    </div>
                    <div className="flex shrink-0 flex-wrap justify-end gap-1">
                      {m.isHead && (
                        <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700">Trưởng phòng</span>
                      )}
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 text-[11px]",
                          m.role === "PRIMARY" ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-600",
                        )}
                      >
                        {MEMBER_ROLE_LABEL[m.role]}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
    </div>
  );
}
