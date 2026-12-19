"use client";

import { useId, useState } from "react";
import { LoaderCircle, Save } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { saveTaskResult } from "@/actions/task-review";
import { actionErrorMessage } from "@/lib/action-error";
import { EVIDENCE_LINK_MAX, normalizeEvidenceLink } from "@/lib/work-evidence-model";
import { RESULT_TEXT_MAX } from "@/lib/task-approval-model";

// Khối "Kết quả" ở chi tiết việc (OGS-172): ô chữ + link, nút "Lưu kết quả" → bình luận "Kết quả" + link thêm vào "Link kết quả"
// (saveTaskResult — cùng cách lưu của OGS-153). Trình duyệt sau đó không bắt nhập lại kết quả. Lỗi máy chủ hiện dưới nút.

const INPUT = "w-full rounded-md border border-slate-200 px-3 text-[14px] sm:text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400";

export function TaskResultForm({ workItemId, onSaved }: { workItemId: string; onSaved: (resultLinks: string[]) => void }) {
  const t = useTranslations("components.taskReview.resultForm");
  const textId = useId();
  const linkId = useId();
  const [text, setText] = useState("");
  const [link, setLink] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const linkInvalid = !!link.trim() && !normalizeEvidenceLink(link);
  const canSave = !saving && !linkInvalid && (!!text.trim() || !!link.trim());

  async function save() {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await saveTaskResult({ workItemId, text: text.trim() || null, links: link.trim() ? [link.trim()] : [] });
      setText("");
      setLink("");
      toast.success(t("daLuu"));
      onSaved(saved.resultLinks);
    } catch (err) {
      setError(actionErrorMessage(err, t("khongLuuDuoc")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/60 p-2.5" data-task-result-form>
      <div>
        <label htmlFor={textId} className="block text-[12px] font-medium text-slate-600">{t("noiDung")}</label>
        <textarea id={textId} value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={RESULT_TEXT_MAX} disabled={saving}
          placeholder={t("noiDungGoiY")} className={`mt-1 resize-y bg-white py-2 ${INPUT}`} />
      </div>
      <div>
        <label htmlFor={linkId} className="block text-[12px] font-medium text-slate-600">{t("link")}</label>
        <input id={linkId} type="url" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} maxLength={EVIDENCE_LINK_MAX}
          disabled={saving} placeholder={t("linkGoiY")} aria-invalid={linkInvalid} className={`mt-1 h-11 bg-white sm:h-9 ${INPUT}`} />
        {linkInvalid && <p className="mt-1 text-[11px] text-red-600">{t("linkKhongHopLe")}</p>}
      </div>
      {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-[12px] text-red-700">{error}</p>}
      <div className="flex justify-end">
        <button type="button" onClick={() => void save()} disabled={!canSave} aria-busy={saving}
          className="inline-flex h-11 items-center gap-1.5 rounded-md bg-slate-800 px-3 text-[13px] font-semibold text-white hover:bg-slate-900 disabled:opacity-50 sm:h-8">
          {saving ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Save size={14} aria-hidden />}
          {saving ? t("dangLuu") : t("luuKetQua")}
        </button>
      </div>
    </div>
  );
}
