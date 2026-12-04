// Khối báo lỗi khi không mở được một trang CRM (không phải thành viên space CRM, space không phải CRM…).
export function CrmAccessError({ message, title = "Không mở được trang này" }: { message: string; title?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center">
      <p className="text-[14px] font-semibold text-slate-800">{title}</p>
      <p className="mt-1 text-[13px] text-slate-500">{message}</p>
    </div>
  );
}
