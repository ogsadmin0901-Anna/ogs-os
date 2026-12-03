import { AlertCircle } from "lucide-react";

/** Báo không mở được tab Dự án (không có quyền, space không có tab này…) — câu báo lấy từ ActionError của server. */
export function ProjectsNotice({ title, message }: { title: string; message: string }) {
  return (
    <section role="status" data-projects-notice className="rounded-2xl border border-slate-200 bg-white px-5 py-10 text-center">
      <AlertCircle size={22} aria-hidden className="mx-auto text-slate-500" />
      <h2 className="mt-3 text-[15px] font-semibold text-slate-900">{title}</h2>
      <p className="mx-auto mt-1.5 max-w-[480px] text-[13px] leading-relaxed text-slate-600">{message}</p>
    </section>
  );
}
