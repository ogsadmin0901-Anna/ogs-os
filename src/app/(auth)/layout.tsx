import { UiThemeSync } from "@/components/theme/ui-theme-sync";

// KHÔNG redirect khi đã có session ở đây: middleware CỐ Ý cho /login đi qua kể cả khi có session
// (để user có JWT cũ/không hợp lệ — vd sau khi DB đổi — vẫn vào được form login mà đăng nhập lại).
// Redirect ở layout sẽ kẹt vòng lặp /login → "/calendar" → requireAuth throw → /login.
export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-slate-50">
      {/* Background pattern */}
      <div className="absolute inset-0 opacity-[0.03]" style={{
        backgroundImage: `url("data:image/svg+xml,%3Csvg width='60' height='60' viewBox='0 0 60 60' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' fill-rule='evenodd'%3E%3Cg fill='%23000000' fill-opacity='1'%3E%3Cpath d='M36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h-4v2h4v4h2V6h4V4h-4zM6 34v-4H4v4H0v2h4v4h2v-4h4v-2H6zM6 4V0H4v4H0v2h4v4h2V6h4V4H6z'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E")`,
      }} />
      {/* Gradient accent */}
      <div className="absolute -left-40 -top-40 h-80 w-80 rounded-full bg-blue-500/10 blur-3xl" />
      <div className="absolute -bottom-40 -right-40 h-80 w-80 rounded-full bg-blue-700/10 blur-3xl" />
      {/* Màn đăng nhập luôn dùng theme Sáng (OGS-184) — kể cả khi đăng xuất từ app đang ở theme khác. */}
      <UiThemeSync theme="light" />
      <div className="relative w-full max-w-md px-4">{children}</div>
    </div>
  );
}
