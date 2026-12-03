// Bộ nhớ công ty — phần cây của 1 dự án (tab "Bộ nhớ" trên trang dự án). THUẦN, có test project-scope.test.ts.
// Thư mục dự án tìm theo projectId (id "mpj-<projectId>" chỉ dùng lúc tạo — model.ts projectFolderId). Cây đầu vào đã bỏ thư mục người
// xem không được thấy (buildMemoryTree + hiddenFoldersFor) → không thấy thư mục dự án = null.

import { flattenTree, type MemoryTreeNode } from "@/lib/corp-memory/model";

function rebase(node: MemoryTreeNode, depth: number): MemoryTreeNode {
  return { ...node, depth, children: node.children.map((c) => rebase(c, depth + 1)) };
}

/** Thư mục của dự án `projectId` kèm cây con, cấp (depth) tính lại từ 0 để vẽ như 1 cây riêng. Không có / bị ẩn → null. */
export function projectMemorySubtree(tree: readonly MemoryTreeNode[], projectId: string): MemoryTreeNode | null {
  const node = flattenTree(tree).find((n) => n.kind === "project" && n.projectId === projectId);
  return node ? rebase(node, 0) : null;
}

/** Id thư mục `node` + mọi thư mục con. */
export function subtreeFolderIds(node: MemoryTreeNode): string[] {
  return flattenTree([node]).map((n) => n.id);
}
