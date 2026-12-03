"use client";

import { useEffect, useState } from "react";
import { SidePanel } from "@/components/side-panel";
import { getRoleDetail } from "@/actions/agent-roles";
import { actionErrorMessage } from "@/lib/action-error";
import type { AgentRoleName } from "@/lib/agent/memory-model";
import { ROLE_LABEL } from "@/lib/agent-training/types";
import type { RoleDetailView } from "@/lib/agent-training/role-view";
import { RoleConfig } from "@/components/agent-training/role-config";
import { RoleKnowledge } from "@/components/agent-training/role-knowledge";
import { RolePreview } from "@/components/agent-training/role-preview";
import { RolePrompt } from "@/components/agent-training/role-prompt";

// Panel "Khung vai trò" của agent đang xem (thay tab "Hồ sơ vai" cũ): khung vai trò bản báo mới nhất, công cụ và giới hạn, kiến thức
// Luôn đưa, xem trước agent nhận gì cho 1 việc / dự án. Nạp khi mở (getRoleDetail — chỉ đọc).

interface RoleProfilePanelProps {
  /** null = đóng. */
  role: AgentRoleName | null;
  onClose: () => void;
  /** Mở 1 mục kiến thức (panel chi tiết của danh sách). */
  onOpenItem: (id: string) => void;
}

export function RoleProfilePanel({ role, onClose, onOpenItem }: RoleProfilePanelProps) {
  return (
    <SidePanel open={role !== null} onClose={onClose} title={role ? `Khung vai trò · Agent ${ROLE_LABEL[role]}` : "Khung vai trò"} width="w-full sm:w-[720px]">
      {role && <ProfileBody key={role} role={role} onOpenItem={onOpenItem} />}
    </SidePanel>
  );
}

function ProfileBody({ role, onOpenItem }: { role: AgentRoleName; onOpenItem: (id: string) => void }) {
  const [detail, setDetail] = useState<RoleDetailView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getRoleDetail(role).then(
      (d) => !cancelled && setDetail(d),
      (err: unknown) => !cancelled && setError(actionErrorMessage(err, "Không tải được hồ sơ vai, thử lại")),
    );
    return () => {
      cancelled = true;
    };
  }, [role]);

  if (error) {
    return (
      <p role="alert" className="px-1 py-6 text-center text-[13px] text-red-600">
        {error}
      </p>
    );
  }
  if (!detail) {
    return (
      <div className="space-y-3 px-1 py-2" aria-busy="true" aria-label="Đang tải">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl bg-slate-100" />
        ))}
      </div>
    );
  }
  return (
    <div className="space-y-4 pb-4">
      <RolePrompt role={role} profile={detail.latest} instances={detail.instances} />
      <RoleConfig profile={detail.latest} />
      <RoleKnowledge role={role} counts={detail.card.counts} items={detail.core} onOpen={onOpenItem} />
      <RolePreview role={role} projects={detail.projects} onOpen={onOpenItem} />
    </div>
  );
}
