"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { getWorkItemAgentStartAt, setWorkItemAgentStartAt } from "@/actions/work-item-agent-start";
import { FieldRow } from "@/components/panel/panel-kit";
import { isWaitingForStart } from "@/lib/agent/agent-start-model";
import { toastActionError } from "@/lib/toast-helpers";
import { useTranslations } from "next-intl";

// Ô "Agent bắt đầu từ" trong Details của panel việc (lib/agent/agent-start-model.ts): chọn ngày + giờ (giờ máy người dùng), lưu khi rời ô;
// ✕ = bỏ hẹn (agent làm ngay). Còn ở tương lai → dòng nhắc agent đang chờ. Không sửa được việc → panel bọc <fieldset disabled>.

/** ISO → "YYYY-MM-DDTHH:mm" theo giờ máy (giá trị của <input type="datetime-local">). */
function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "YYYY-MM-DDTHH:mm" (giờ máy) → ISO; "" → "". */
function fromLocalInput(local: string): string {
  if (!local) return "";
  const d = new Date(local);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

interface WorkItemAgentStartRowProps {
  workItemId: string;
}

export function WorkItemAgentStartRow({ workItemId }: WorkItemAgentStartRowProps) {
  const tlLibText = useTranslations("common.libText");
  const t = useTranslations("components.spaces.workItemAgentStartRow");
  const [saved, setSaved] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let alive = true;
    getWorkItemAgentStartAt(workItemId)
      .then(({ agentStartAt }) => {
        if (!alive) return;
        setSaved(agentStartAt);
        setDraft(toLocalInput(agentStartAt));
        setLoaded(true);
      })
      // Ô phụ: không tải được (mất quyền xem / lỗi mạng) → ẩn, các ô khác của panel vẫn dùng bình thường.
      .catch(() => {
        if (alive) setLoaded(false);
      });
    return () => {
      alive = false;
    };
  }, [workItemId]);

  if (!loaded) return null;

  async function save(local: string) {
    const iso = fromLocalInput(local);
    if (iso === (saved ?? "")) return;
    setPending(true);
    try {
      const { agentStartAt } = await setWorkItemAgentStartAt(workItemId, iso);
      setSaved(agentStartAt);
      setDraft(toLocalInput(agentStartAt));
    } catch (err) {
      setDraft(toLocalInput(saved));
      toastActionError(err, t("khongLuuDuocGioAgent"));
    } finally {
      setPending(false);
    }
  }

  const waiting = saved !== null && isWaitingForStart(new Date(saved), new Date());
  return (
    <FieldRow label={tlLibText("AGENT_START_LABEL")}>
      <div className="flex items-center gap-1">
        <input
          type="datetime-local"
          value={draft}
          disabled={pending}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => void save(draft)}
          aria-label={tlLibText("AGENT_START_LABEL")}
          className="h-8 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-[13px] text-slate-700 transition-colors hover:border-slate-300 focus-visible:border-blue-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30 disabled:opacity-60"
        />
        {saved && (
          <button
            type="button"
            onClick={() => void save("")}
            disabled={pending}
            title={t("boHenGioAgentLam")}
            aria-label={t("boHenGioAgentBat")}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 disabled:opacity-50"
          >
            <X size={14} aria-hidden />
          </button>
        )}
      </div>
      {waiting ? (
        <p className="mt-1 text-[11px] text-amber-700">{t("agentChoToiGioNay")}</p>
      ) : (
        !saved && <p className="mt-1 text-[11px] text-slate-400">{t("deTrongAgentLamNgay")}</p>
      )}
    </FieldRow>
  );
}
