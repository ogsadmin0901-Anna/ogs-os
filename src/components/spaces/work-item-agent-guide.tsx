"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { getWorkItemAgentGuide, updateWorkItemAgentGuide } from "@/actions/work-item-agent-guide";
import { PanelSection } from "@/components/panel/panel-kit";
import { RichTextEditor } from "@/components/rich-text-editor";
import { Button } from "@/components/ui/button";
import { AGENT_GUIDE_LABEL } from "@/lib/agent/agent-guide-model";
import { toastActionError } from "@/lib/toast-helpers";

// Ô "Hướng dẫn chi tiết cho Agent" dưới Mô tả trong panel việc (lib/agent/agent-guide-model.ts): người giao viết luồng / cách làm chi tiết, mọi
// bot đọc, không bot nào sửa. Luôn mở (trống thì hiện câu gợi ý cách viết). Tự tải dữ liệu (như ô Repo); lưu / huỷ như Mô tả. Không sửa được việc → panel bọc
// <fieldset disabled> nên nút tự khoá; server vẫn kiểm quyền.

const PLACEHOLDER =
  "Viết cho agent cách làm việc này: đi từ repo nào sang repo nào, sửa ở đâu, dữ liệu đi qua đâu, chỗ nào dễ sai, kiểm bằng cách nào…";

interface WorkItemAgentGuideProps {
  workItemId: string;
}

export function WorkItemAgentGuide({ workItemId }: WorkItemAgentGuideProps) {
  const [saved, setSaved] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    getWorkItemAgentGuide(workItemId)
      .then(({ agentGuide }) => {
        if (!alive) return;
        setSaved(agentGuide);
        setDraft(agentGuide ?? "");
        setLoaded(true);
      })
      // Ô phụ: không tải được (mất quyền xem / lỗi mạng) → ẩn ô, các ô khác của panel vẫn dùng bình thường.
      .catch(() => {
        if (alive) setLoaded(false);
      });
    return () => {
      alive = false;
    };
  }, [workItemId]);

  if (!loaded) return null;

  async function save() {
    setSaving(true);
    try {
      const { agentGuide } = await updateWorkItemAgentGuide(workItemId, draft);
      setSaved(agentGuide);
      setDraft(agentGuide ?? "");
      setEditing(false);
      toast.success("Đã lưu hướng dẫn chi tiết cho Agent");
    } catch (err) {
      toastActionError(err, "Không lưu được hướng dẫn chi tiết cho Agent");
    } finally {
      setSaving(false);
    }
  }

  function cancel() {
    setDraft(saved ?? "");
    setEditing(false);
  }

  return (
    <PanelSection title={AGENT_GUIDE_LABEL}>
      {editing ? (
        <>
          <RichTextEditor value={draft} onChange={setDraft} autoFocus placeholder={PLACEHOLDER} upload={{ kind: "workItem", entityId: workItemId }} />
          <div className="sticky bottom-0 z-10 -mx-1 mt-2 flex items-center gap-2 bg-white px-1 py-2">
            <Button onClick={save} disabled={saving || draft === (saved ?? "")} className="h-8 bg-blue-600 px-3 text-[12px] font-medium hover:bg-blue-700 disabled:opacity-50">
              {saving ? "Đang lưu..." : "Lưu"}
            </Button>
            <button type="button" onClick={cancel} className="text-[12px] text-slate-500 hover:text-slate-700">
              Huỷ
            </button>
            <span className="ml-auto text-[11px] text-slate-400">Agent đọc nguyên văn, không agent nào sửa ô này</span>
          </div>
        </>
      ) : (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="-mx-1 block min-h-[44px] w-[calc(100%+0.5rem)] rounded-lg border border-transparent px-2 py-2 text-left text-[13px] text-slate-700 transition-colors hover:border-slate-200 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
        >
          {saved ? <RichTextEditor value={saved} readOnly /> : <span className="text-slate-400">{PLACEHOLDER}</span>}
        </button>
      )}
    </PanelSection>
  );
}
