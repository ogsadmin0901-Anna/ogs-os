import { NextResponse } from "next/server";
import { cookies } from "next/headers";

export async function GET() {
  const cookieStore = await cookies();

  // Clear all auth cookies
  cookieStore.getAll().forEach((cookie) => {
    if (cookie.name.includes("authjs") || cookie.name.includes("next-auth")) {
      cookieStore.delete(cookie.name);
    }
  });

  // Redirect bằng path TƯƠNG ĐỐI: trình duyệt tự resolve theo origin thật của nó.
  // Tránh open-redirect / host-header injection (không tin Host của req) và không fallback localhost.
  return new NextResponse(null, { status: 302, headers: { Location: "/login" } });
}
