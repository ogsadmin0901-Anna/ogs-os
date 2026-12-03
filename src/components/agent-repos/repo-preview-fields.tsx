"use client";

import { AutoGrowTextarea } from "@/components/ui/auto-grow-textarea";
import { Switch } from "@/components/ui/switch";
import { PREVIEW_PLACEHOLDERS, REPO_INPUT_LIMITS, REPO_LIMITS } from "@/lib/agent/repo-model";
import { cn } from "@/lib/utils";
import { FIELD, TEXTAREA } from "@/components/agent-training/training-ui";
import type { RepoFormState } from "./repo-form";
import { CODE_ONLY_KINDS, Field, FormSection, MONO_FIELD, ToggleChips } from "./repo-ui";

// Phần "Chạy thử" của hộp sửa repo: cách Tester dựng bản chạy thử của việc (lệnh chuẩn bị / chạy, đường dẫn kiểm sống, cơ sở dữ
// liệu thử, repo chạy trước, biến môi trường, tài khoản thử, thời gian chờ). Chỉ giá trị THỬ — server chặn token / mật khẩu thật.
// Repo mobile: chạy thử trên máy ảo Android (bộ chạy tự build APK trỏ API dev) — chỉ cần tài khoản thử đăng nhập app.

interface RepoPreviewFieldsProps {
  form: RepoFormState;
  set: (patch: Partial<RepoFormState>) => void;
  /** Key các repo khác (chọn "chạy sau"). */
  otherKeys: string[];
  disabled: boolean;
}

export function RepoPreviewFields({ form, set, otherKeys, disabled }: RepoPreviewFieldsProps) {
  const codeOnly = CODE_ONLY_KINDS.includes(form.kind);
  return (
    <FormSection title="Chạy thử" hint="Tester dựng bản chạy thử của việc theo cách dưới đây: cơ sở dữ liệu thử riêng, chạy xong là xoá.">
      <label className="flex items-center gap-2 text-[13px] text-slate-700">
        <Switch checked={form.previewOn} onChange={(previewOn) => set({ previewOn })} disabled={disabled} aria-label="Chạy thử được" />
        {form.previewOn ? (codeOnly ? "Chạy thử trên máy ảo Android" : "Chạy thử được") : "Không chạy thử — Tester chỉ kiểm code"}
      </label>

      {form.previewOn && codeOnly && (
        <div className="space-y-4">
          <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[12px] leading-relaxed text-sky-900">
            Tester / UI-UX build app trỏ <b>API dev</b>, cài lên máy ảo Android, bấm thử theo tiêu chí và chụp ảnh. Không bao giờ chạy với dữ
            liệu thật.
          </p>
          <LoginField form={form} set={set} disabled={disabled} hint="Cách vào app trên môi trường dev, ghi đủ các ô màn hình đăng nhập hỏi: SĐT / mật khẩu (app khách), club / tên đăng nhập / mật khẩu (ARX), hoặc SĐT nhập lần đầu để tạo máy (app bảng điểm). Mỗi lượt kiểm app được cài mới." placeholder="club ABC / nhanvien01 / matkhauthu" />
        </div>
      )}

      {form.previewOn && !codeOnly && (
        <div className="space-y-4">
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-relaxed text-amber-900">
            Chỉ ghi giá trị <b>thử</b> — không dán mật khẩu, token thật. Có sẵn:{" "}
            {PREVIEW_PLACEHOLDERS.map((p) => (
              <code key={p} className="mx-0.5 inline-block whitespace-nowrap rounded bg-white/70 px-1 font-mono text-[11px]">
                {p}
              </code>
            ))}
            . Dịch vụ phải nghe ở <code className="rounded bg-white/70 px-1 font-mono text-[11px]">{"${HOST}:${PORT}"}</code>.
          </p>

          <Field id="repo-setup" label="Lệnh chuẩn bị" hint="Chạy 1 lần sau khi cài, theo thứ tự (dựng bảng, tạo tài khoản thử…). Mỗi dòng 1 lệnh.">
            <AutoGrowTextarea
              id="repo-setup"
              aria-describedby="repo-setup-hint"
              value={form.setup}
              onChange={(e) => set({ setup: e.target.value })}
              minRows={3}
              disabled={disabled}
              spellCheck={false}
              placeholder={"npx prisma db push\nnpx tsx prisma/seed.ts"}
              className={cn(TEXTAREA, MONO_FIELD)}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
            <Field id="repo-start" label="Lệnh chạy" hint="Lệnh giữ dịch vụ chạy suốt lúc test.">
              <input
                id="repo-start"
                aria-describedby="repo-start-hint"
                value={form.start}
                onChange={(e) => set({ start: e.target.value })}
                maxLength={REPO_LIMITS.command}
                disabled={disabled}
                spellCheck={false}
                placeholder="npx next dev -H ${HOST} -p ${PORT}"
                className={cn(FIELD, MONO_FIELD)}
              />
            </Field>
            <Field id="repo-health" label="Đường dẫn kiểm sống" hint="Mở được trang này là đã chạy.">
              <input
                id="repo-health"
                aria-describedby="repo-health-hint"
                value={form.healthPath}
                onChange={(e) => set({ healthPath: e.target.value })}
                maxLength={REPO_INPUT_LIMITS.healthPath}
                disabled={disabled}
                spellCheck={false}
                placeholder="/login"
                className={cn(FIELD, MONO_FIELD)}
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <span className="block text-[12px] font-medium text-slate-500">Cơ sở dữ liệu thử</span>
              <label className="flex items-center gap-2 text-[13px] text-slate-700">
                <Switch checked={form.needsDb} onChange={(needsDb) => set({ needsDb })} disabled={disabled} aria-label="Cần cơ sở dữ liệu thử" />
                {form.needsDb ? "Cần — tạo Postgres trống riêng" : "Không cần"}
              </label>
              <p className="text-[12px] text-slate-500">
                Địa chỉ nằm ở <code className="font-mono text-[11px]">{"${DB_URL}"}</code>.
              </p>
            </div>
            <Field id="repo-timeout" label="Chờ tối đa (giây)" hint={`Quá thời gian mà chưa sống thì báo lỗi. ${REPO_INPUT_LIMITS.startTimeoutMinSec}–${REPO_LIMITS.startTimeoutSec} giây.`}>
              <input
                id="repo-timeout"
                aria-describedby="repo-timeout-hint"
                type="number"
                inputMode="numeric"
                min={REPO_INPUT_LIMITS.startTimeoutMinSec}
                max={REPO_LIMITS.startTimeoutSec}
                value={form.startTimeoutSec}
                onChange={(e) => set({ startTimeoutSec: e.target.value })}
                disabled={disabled}
                className={cn(FIELD, "tabular-nums sm:max-w-40")}
              />
            </Field>
          </div>

          <div className="space-y-1">
            <span className="block text-[12px] font-medium text-slate-500">Chạy sau repo</span>
            <ToggleChips
              label="Chạy sau repo"
              options={otherKeys.map((k) => ({ value: k, label: k }))}
              value={form.needs}
              onChange={(needs) => set({ needs })}
              disabled={disabled}
              empty="Chưa có repo khác trong danh sách."
            />
            <p className="text-[12px] text-slate-500">
              Repo phải chạy trước (vd app cần backend). Địa chỉ của repo đó: <code className="font-mono text-[11px]">{"${URL:<key>}"}</code>.
            </p>
          </div>

          <Field id="repo-env" label="Biến môi trường" hint="Mỗi dòng TÊN=giá trị. Dòng bắt đầu bằng # được bỏ qua.">
            <AutoGrowTextarea
              id="repo-env"
              aria-describedby="repo-env-hint"
              value={form.env}
              onChange={(e) => set({ env: e.target.value })}
              minRows={3}
              disabled={disabled}
              spellCheck={false}
              placeholder={"DATABASE_URL=${DB_URL}\nAUTH_SECRET=${RANDOM}\nNEXTAUTH_URL=${URL}"}
              className={cn(TEXTAREA, MONO_FIELD)}
            />
          </Field>

          <LoginField form={form} set={set} disabled={disabled} hint="Tester đăng nhập bằng tài khoản này. Ghi dạng tên / mật khẩu thử." placeholder="admin / admin123 (tạo lúc chuẩn bị)" />
        </div>
      )}
    </FormSection>
  );
}

function LoginField({ form, set, disabled, hint, placeholder }: Pick<RepoPreviewFieldsProps, "form" | "set" | "disabled"> & { hint: string; placeholder: string }) {
  return (
    <Field id="repo-login" label="Tài khoản thử" hint={hint}>
      <input
        id="repo-login"
        aria-describedby="repo-login-hint"
        value={form.loginHint}
        onChange={(e) => set({ loginHint: e.target.value })}
        maxLength={REPO_INPUT_LIMITS.loginHint}
        disabled={disabled}
        placeholder={placeholder}
        className={FIELD}
      />
    </Field>
  );
}
