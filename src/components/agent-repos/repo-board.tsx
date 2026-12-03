"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import { PRIMARY_BUTTON } from "@/components/agent-training/training-ui";
import {
  createAgentRepo,
  deleteAgentRepo,
  setAgentRepoActive,
  updateAgentRepo,
  type AgentRepoAdminItem,
} from "@/actions/agent-repos";
import { RepoDialog } from "./repo-dialog";
import { RepoList } from "./repo-list";

// Tab Repo của Users → Agent AI: danh sách repo agent được làm + thêm / sửa / bật tắt / xoá. Dữ liệu do trang server nạp
// (listAgentRepos); ghi xong thì router.refresh() để nạp lại.

interface RepoBoardProps {
  repos: AgentRepoAdminItem[];
}

type Editing = { repo: AgentRepoAdminItem | null } | null;

export function RepoBoard({ repos }: RepoBoardProps) {
  const router = useRouter();
  const [editing, setEditing] = useState<Editing>(null);
  const [deleting, setDeleting] = useState<AgentRepoAdminItem | null>(null);
  const [busy, setBusy] = useState(false);
  const activeCount = repos.filter((r) => r.active).length;

  async function toggle(repo: AgentRepoAdminItem, active: boolean) {
    setBusy(true);
    try {
      await setAgentRepoActive(repo.id, active);
      toast.success(active ? `Đã bật ${repo.name}` : `Đã tắt ${repo.name} — agent không dùng repo này nữa`);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không đổi được, thử lại"));
    } finally {
      setBusy(false);
    }
  }

  async function save(input: Record<string, unknown>) {
    const current = editing?.repo ?? null;
    if (current) await updateAgentRepo(current.id, input);
    else await createAgentRepo(input);
    toast.success(current ? "Đã lưu repo" : "Đã thêm repo");
    setEditing(null);
    router.refresh();
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      await deleteAgentRepo(deleting.id);
      toast.success(`Đã xoá ${deleting.name}`);
      setDeleting(null);
      setEditing(null);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không xoá được, thử lại"));
    } finally {
      setBusy(false);
    }
  }

  const editingRepo = editing?.repo ?? null;
  return (
    <div className="space-y-4">
      {repos.length === 0 ? (
        <EmptyState onAdd={() => setEditing({ repo: null })} />
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="max-w-2xl space-y-1 text-[13px] text-slate-600">
              <p className="font-medium text-slate-800">Repo (mã nguồn) agent được làm</p>
              <p>
                Repo dùng chung cho mọi space. Agent PO đề xuất repo cho từng việc, người duyệt plan chọn hoặc sửa: Dev mở đúng các repo
                đó, Tester dựng bản chạy thử chung để kiểm. Việc chưa chọn repo thì Agent Dev hỏi PO trước khi làm. Tắt repo = agent không
                dùng nữa.
              </p>
              <p className="text-[12px] text-slate-500">
                {repos.length} repo · {activeCount} đang bật
              </p>
            </div>
            <button type="button" className={PRIMARY_BUTTON} onClick={() => setEditing({ repo: null })}>
              <PlusIcon /> Thêm repo
            </button>
          </div>
          <RepoList repos={repos} busy={busy} onOpen={(repo) => setEditing({ repo })} onToggle={toggle} />
        </>
      )}

      {editing && (
        <RepoDialog
          key={editingRepo?.id ?? "new"}
          repo={editingRepo}
          otherKeys={repos.filter((r) => r.id !== editingRepo?.id).map((r) => r.key)}
          onClose={() => setEditing(null)}
          onSubmit={save}
          onDelete={editingRepo ? () => setDeleting(editingRepo) : null}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        title={`Xoá repo "${deleting?.name ?? ""}"?`}
        description="Agent không còn thấy repo này. Chỉ xoá được khi chưa việc nào chọn repo — còn thì tắt repo."
        confirmLabel="Xoá"
        cancelLabel="Huỷ"
        variant="danger"
        busy={busy}
        busyLabel="Đang xoá…"
        onCancel={() => setDeleting(null)}
        onConfirm={() => void remove()}
      />
    </div>
  );
}

function PlusIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function EmptyState({ onAdd }: { onAdd: () => void }) {
  return (
    <section aria-labelledby="repo-empty-title" className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="mx-auto text-slate-400">
        <path d="M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM18 9a9 9 0 0 1-9 9" />
      </svg>
      <h2 id="repo-empty-title" className="mt-3 text-[15px] font-semibold text-slate-900">
        Chưa có repo nào
      </h2>
      <p className="mx-auto mt-1 max-w-lg text-[13px] text-slate-600">
        Thêm các repo (mã nguồn) của công ty mà agent được làm. Mỗi việc chọn repo nó đụng tới — Dev mở đúng các repo đó, Tester dựng bản
        chạy thử chung để kiểm. Chưa có repo nào thì agent dùng repo mặc định như cũ.
      </p>
      <button type="button" className={`${PRIMARY_BUTTON} mt-4`} onClick={onAdd}>
        <PlusIcon /> Thêm repo
      </button>
    </section>
  );
}
