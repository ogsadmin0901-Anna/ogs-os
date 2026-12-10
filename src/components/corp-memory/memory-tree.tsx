"use client";

import { CustomSelect } from "@/components/custom-select";
import { flattenTree, type MemoryTreeNode } from "@/lib/corp-memory/model";
import { cn } from "@/lib/utils";
import { FOCUS, FolderIcon } from "./memory-ui";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Cây thư mục (máy tính: cột trái, mở / thu gọn, đếm file cả cây con) và ô chọn thư mục (điện thoại: cây thu thành danh sách thụt lề).

interface MemoryTreeProps {
  tree: readonly MemoryTreeNode[];
  selectedId: string | null;
  expanded: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onSelect: (id: string) => void;
}

const KIND_HINT = (t: Translate): Readonly<Record<string, string>> => ({ product: t("sanPham"), project: t("duAn") });

function TreeRow({ node, selectedId, expanded, onToggle, onSelect }: MemoryTreeProps & { node: MemoryTreeNode }) {
  const t = useTranslations("components.corpMemory.memoryTree");
  const open = expanded.has(node.id);
  const selected = node.id === selectedId;
  const hasChildren = node.children.length > 0;
  return (
    <li role="treeitem" aria-expanded={hasChildren ? open : undefined} aria-selected={selected}>
      <div
        className={cn("group flex items-center rounded-md pr-1 transition-colors", selected ? "bg-blue-50" : "hover:bg-slate-50")}
        style={{ paddingLeft: `${node.depth * 14}px` }}
      >
        <button
          type="button"
          onClick={() => onToggle(node.id)}
          aria-label={open ? t("thuGon", { name: node.name }) : t("mo", { name: node.name })}
          tabIndex={hasChildren ? 0 : -1}
          className={cn("flex h-7 w-6 shrink-0 items-center justify-center rounded text-slate-400 hover:text-slate-700", FOCUS, !hasChildren && "invisible")}
        >
          <svg aria-hidden="true" className={cn("transition-transform duration-150", open ? "" : "-rotate-90")} width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
        <button
          type="button"
          onClick={() => onSelect(node.id)}
          title={KIND_HINT(t)[node.kind] ? `${KIND_HINT(t)[node.kind]}: ${node.name}` : node.name}
          className={cn("flex min-w-0 flex-1 items-center gap-1.5 rounded py-1.5 pl-0.5 text-left text-[13px]", FOCUS, selected ? "font-semibold text-blue-700" : "text-slate-700")}
        >
          <FolderIcon className={cn("shrink-0", node.kind === "product" ? "text-amber-500" : node.kind === "project" ? "text-emerald-600" : selected ? "text-blue-600" : "text-slate-400")} />
          <span className="min-w-0 flex-1 truncate">{node.name}</span>
          {node.totalCount > 0 && <span className="shrink-0 text-[11px] tabular-nums text-slate-500">{node.totalCount}</span>}
        </button>
      </div>
      {hasChildren && open && (
        <ul role="group">
          {node.children.map((child) => (
            <TreeRow key={child.id} node={child} tree={[]} selectedId={selectedId} expanded={expanded} onToggle={onToggle} onSelect={onSelect} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function MemoryTree(props: MemoryTreeProps) {
  const t = useTranslations("components.corpMemory.memoryTree");
  return (
    <ul role="tree" aria-label={t("thuMucBoNho")} className="space-y-px">
      {props.tree.map((node) => (
        <TreeRow key={node.id} node={node} {...props} />
      ))}
    </ul>
  );
}

/** Điện thoại: chọn thư mục bằng ô chọn (thụt lề theo cấp, có số file). */
export function MemoryFolderSelect({ tree, selectedId, onSelect }: Pick<MemoryTreeProps, "tree" | "selectedId" | "onSelect">) {
  const t = useTranslations("components.corpMemory.memoryTree");
  const options = flattenTree(tree).map((n) => ({ value: n.id, label: n.totalCount > 0 ? `${n.name} (${n.totalCount})` : n.name, depth: n.depth }));
  return <CustomSelect value={selectedId ?? ""} onChange={onSelect} options={options} placeholder={t("chonThuMuc")} aria-label={t("thuMuc")} />;
}
