"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { getWorkItemAgentGuide, updateWorkItemAgentGuide } from "@/actions/work-item-agent-guide";
import { PanelSection } from "@/components/panel/panel-kit";
import { RichTextEditor } from "@/components/rich-text-editor";
import { Button } from "@/components/ui/button";
import { toastActionError } from "@/lib/toast-helpers";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Ô "Hướng dẫn chi tiết cho Agent" dưới Mô tả trong panel việc (lib/agent/agent-guide-model.ts): người giao viết luồng / cách làm chi tiết, mọi
// bot đọc, không bot nào sửa. Luôn mở (trống thì hiện câu gợi ý cách viết). Tự tải dữ liệu (như ô Repo); lưu / huỷ như Mô tả. Không sửa được việc → panel bọc
// <fieldset disabled> nên nút tự khoá; server vẫn kiểm quyền.

const PLACEHOLDER = (t: Translate) => (t("vietChoAgentCachLam"));

interface WorkItemAgentGuideProps {
  workItemId: string;
}

export function WorkItemAgentGuide({ workItemId }: WorkItemAgentGuideProps) {
  const tlLibText = useTranslations("common.libText");
  const t = useTranslations("components.spaces.workItemAgentGuide");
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
      toast.success(t("daLuuHuongDanChi"));
    } catch (err) {
      toastActionError(err, t("khongLuuDuocHuongDan"));
    } finally {
      setSaving(false);
    }
  }

  function cancel() {
    setDraft(saved ?? "");
    setEditing(false);
  }

  return (
    <PanelSection title={tlLibText("AGENT_GUIDE_LABEL")}>
      {editing ? (
        <>
          <RichTextEditor value={draft} onChange={setDraft} autoFocus placeholder={PLACEHOLDER(t)} upload={{ kind: "workItem", entityId: workItemId }} />
          <div className="sticky bottom-0 z-10 -mx-1 mt-2 flex items-center gap-2 bg-white px-1 py-2">
            <Button onClick={save} disabled={saving || draft === (saved ?? "")} className="h-8 bg-blue-600 px-3 text-[12px] font-medium hover:bg-blue-700 disabled:opacity-50">
              {saving ? t("dangLuu") : t("luu")}
            </Button>
            <button type="button" onClick={cancel} className="text-[12px] text-slate-500 hover:text-slate-700">
              {t("huy")}
            </button>
            <span className="ml-auto text-[11px] text-slate-400">{t("agentDocNguyenVanKhong")}</span>
          </div>
        </>
      ) : (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="-mx-1 block min-h-[44px] w-[calc(100%+0.5rem)] rounded-lg border border-transparent px-2 py-2 text-left text-[13px] text-slate-700 transition-colors hover:border-slate-200 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
        >
          {saved ? <RichTextEditor value={saved} readOnly /> : <span className="text-slate-400">{PLACEHOLDER(t)}</span>}
        </button>
      )}
    </PanelSection>
  );
}
