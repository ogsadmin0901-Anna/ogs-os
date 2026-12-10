"use client";

import { useEffect, useState } from "react";
import { getAgentChecks, setAgentCheck, type AgentChecksTarget, type AgentChecksView, type AgentCheckView } from "@/actions/agent-checks";
import { CustomSelect } from "@/components/custom-select";
import { FieldRow } from "@/components/panel/panel-kit";
import { CHECK_FIELDS, CHECK_KEYS, CHOICE_LABELS, parseCheckChoice, type CheckChoice, type CheckKey } from "@/lib/agent/run-checks-model";
import { toastActionError } from "@/lib/toast-helpers";
import { useTranslations } from "next-intl";

// 2 ô "Agent UI/UX" / "Agent Tester" trong Details của panel việc + panel subtask: chạy hay bỏ qua từng bước kiểm cho việc này.
// "Để agent chọn" = Agent PO tự chọn (đã chọn thì hiện vd "Bỏ qua · Agent PO chọn"); Chạy / Bỏ qua = người chọn, agent không đổi nữa.
// Tự tải + lưu ngay (src/actions/agent-checks.ts — quyền sửa việc như các ô khác); không sửa được → panel bọc <fieldset disabled>.

const OPTIONS: { value: CheckChoice; label: string }[] = (["auto", "run", "skip"] as const).map((c) => ({ value: c, label: CHOICE_LABELS[c] }));

/** Agent đã chọn (chưa ai khoá): ô hiện "Bỏ qua · Agent PO chọn" bằng chữ xám, menu vẫn đủ 3 lựa chọn. */
const isAgentPicked = (check: AgentCheckView): boolean => check.choice === "auto" && check.display !== CHOICE_LABELS.auto;

interface AgentChecksRowsProps {
  target: AgentChecksTarget;
}

export function AgentChecksRows({ target }: AgentChecksRowsProps) {
  const tlCheckChoice = useTranslations("common.checkChoice");
  const t = useTranslations("components.spaces.agentChecksField");
  const workItemId = "workItemId" in target ? target.workItemId : null;
  const subtaskId = "subtaskId" in target ? target.subtaskId : null;
  const [view, setView] = useState<AgentChecksView | null>(null);
  const [pending, setPending] = useState<CheckKey | null>(null);

  useEffect(() => {
    let alive = true;
    getAgentChecks(subtaskId !== null ? { subtaskId } : { workItemId: workItemId ?? "" })
      .then((v) => {
        if (alive) setView(v);
      })
      // Ô phụ: không tải được (mất quyền xem / lỗi mạng) → ẩn, các ô khác của panel vẫn dùng bình thường.
      .catch(() => {
        if (alive) setView(null);
      });
    return () => {
      alive = false;
    };
  }, [workItemId, subtaskId]);

  if (!view) return null;

  // "Để agent chọn" khi agent đã chọn = xoá lựa chọn của agent (về như cũ); chọn lại đúng ô đang chọn → không làm gì.
  async function choose(key: CheckKey, value: string) {
    const choice = parseCheckChoice(value);
    if (!view || !choice || (choice === view[key].choice && !isAgentPicked(view[key]))) return;
    const before = view;
    setView({ ...view, [key]: { choice, display: tlCheckChoice(choice) } });
    setPending(key);
    try {
      setView(await setAgentCheck(subtaskId !== null ? { subtaskId } : { workItemId: workItemId ?? "" }, key, choice));
    } catch (err) {
      setView(before);
      toastActionError(err, t("khongLuuDuocLuaChon"));
    } finally {
      setPending(null);
    }
  }

  return (
    <>
      {CHECK_KEYS.map((key) => {
        const check = view[key];
        const agentPicked = isAgentPicked(check);
        return (
          <FieldRow key={key} label={CHECK_FIELDS[key].label}>
            <CustomSelect
              size="sm"
              value={agentPicked ? "" : check.choice}
              placeholder={check.display}
              onChange={(v) => void choose(key, v)}
              options={OPTIONS.map((o) => ({ ...o, label: tlCheckChoice(o.value) }))}
              disabled={pending !== null}
              aria-label={`${CHECK_FIELDS[key].label}: ${check.display}`}
            />
          </FieldRow>
        );
      })}
    </>
  );
}
