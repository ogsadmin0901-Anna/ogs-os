"use client";

import { useState } from "react";
import { toast } from "sonner";
import { CustomSelect } from "@/components/custom-select";
import { saveFinanceSpace, type FinanceSpaceSettings } from "@/actions/app-settings";
import { actionErrorMessage } from "@/lib/action-error";

// Cài đặt → Dự án (OGS-66): chọn Space Finance — nút "Tạo việc cho Finance" trên mốc dự án tạo việc ở space này. Chỉ admin.

export function FinanceSpaceForm({ initial }: { initial: FinanceSpaceSettings }) {
  const [saved, setSaved] = useState(initial.financeSpaceId ?? "");
  const [value, setValue] = useState(saved);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const result = await saveFinanceSpace(value || null);
      setSaved(result.financeSpaceId ?? "");
      toast.success(result.financeSpaceId ? "Đã lưu space Finance" : "Đã bỏ chọn space Finance");
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không lưu được space Finance"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="max-w-xl rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="text-[14px] font-semibold text-slate-900">Space Finance</h2>
      <p className="mt-1 text-[12px] text-slate-500">
        Khi khách đã nghiệm thu một mốc, nút “Tạo việc cho Finance” trên mốc sẽ tạo việc ở space này. Chưa chọn thì nút mờ.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <div className="min-w-[240px] flex-1">
          <CustomSelect
            aria-label="Space Finance"
            value={value}
            onChange={setValue}
            placeholder="Chưa chọn"
            size="sm"
            options={[{ value: "", label: "Chưa chọn" }, ...initial.spaces.map((s) => ({ value: s.id, label: s.name }))]}
          />
        </div>
        <button
          type="button"
          onClick={save}
          disabled={busy || value === saved}
          className="inline-flex h-8 items-center rounded-md bg-blue-600 px-3 text-[13px] font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
        >
          {busy ? "Đang lưu…" : "Lưu"}
        </button>
      </div>
    </section>
  );
}
