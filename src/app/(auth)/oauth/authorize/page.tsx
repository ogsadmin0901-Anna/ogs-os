import Image from "next/image";
import { redirect } from "next/navigation";
import { decideMcpConnection } from "@/actions/mcp-oauth";
import { BrandMark } from "@/components/branding/branding-provider";
import { getBranding } from "@/lib/branding";
import { DEFAULT_LOGO_WIDE } from "@/lib/branding-model";
import { findClient, isRedirectAllowedNow } from "@/lib/mcp/oauth";
import { checkAuthorizeParams, clientLabel, redirectWith } from "@/lib/mcp/oauth-model";
import { getActiveRouteSession } from "@/lib/require-auth";

// Trang "Cho phép" của connector Claude (OAuth 2.1 authorization endpoint — docs/MCP.md). Cần đăng nhập OS (middleware chuyển về /login
// rồi quay lại). Bấm Cho phép → src/actions/mcp-oauth.ts cấp mã và quay về ứng dụng. Không nhúng được vào khung (next.config headers).

export const dynamic = "force-dynamic";
export const metadata = { title: "Kết nối ứng dụng" };

type SearchParams = Record<string, string | string[] | undefined>;

const CAN_DO = [
  "Xem, tìm, tạo và sửa việc; bình luận vào việc",
  "Xem lịch của bạn và tạo sự kiện",
  "Xem space, sprint, thành viên",
  "Đọc Bộ nhớ công ty, thêm / sửa file (có lịch sử, không xoá)",
];

async function Card({ children }: { children: React.ReactNode }) {
  const { appName, logoUrl } = await getBranding();
  return (
    <div className="animate-fade-in rounded-2xl border border-slate-200 bg-white p-8 shadow-[0_8px_40px_-12px_rgba(0,0,0,0.16)]">
      <div className="mb-6 flex flex-col items-center">
        {logoUrl ? (
          <>
            <BrandMark src={logoUrl} size={48} priority className="mb-2" />
            <p className="text-[15px] font-bold text-slate-900">{appName}</p>
          </>
        ) : (
          <>
            <Image src={DEFAULT_LOGO_WIDE} alt="" width={960} height={424} priority className="h-auto w-40" />
            <p className="sr-only">{appName}</p>
          </>
        )}
      </div>
      {children}
    </div>
  );
}

export default async function AuthorizePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const get = (name: string): string | null => {
    const v = params[name];
    return typeof v === "string" ? v : null;
  };
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (typeof v === "string") query.set(k, v);

  // Phiên cũ / tài khoản đã khoá → đăng nhập lại rồi quay về đúng yêu cầu này.
  const session = await getActiveRouteSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(`/oauth/authorize?${query}`)}`);

  const client = await findClient(get("client_id") ?? "");
  const check = checkAuthorizeParams(get, client, isRedirectAllowedNow);
  if (!check.ok && !check.fatal) redirect(redirectWith(check.redirectUri, { error: check.error, error_description: check.description, state: check.state }));
  if (!check.ok || !client) {
    return (
      <Card>
        <h1 className="text-center text-[17px] font-semibold text-slate-900">Không kết nối được</h1>
        <p role="alert" className="mt-2 text-center text-[13px] text-slate-600">
          {check.ok ? "Ứng dụng chưa đăng ký." : check.message} Quay lại ứng dụng và bấm Kết nối lần nữa.
        </p>
      </Card>
    );
  }

  const { clientId, redirectUri, codeChallenge, state } = check.value;
  // Tên ứng dụng tự khai không đáng tin (ai cũng đăng ký được) → hiện theo địa chỉ quay về: của Claude thì "Claude".
  const { label, host } = clientLabel(redirectUri, client.name);
  const { appName } = await getBranding();
  return (
    <Card>
      <h1 className="text-center text-[17px] font-semibold text-slate-900">Cho {label} dùng {appName}?</h1>
      <p className="mt-2 text-center text-[13px] text-slate-600">
        <span className="font-semibold text-slate-800">{label}</span> ({host}) sẽ làm việc trên {appName} dưới tên{" "}
        <span className="font-semibold text-slate-800">{session.user.name}</span>, đúng theo quyền của bạn.
      </p>
      <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-center text-[12px] font-medium text-amber-800">
        Chỉ bấm Cho phép nếu chính bạn vừa bấm Kết nối trong Claude. Người khác gửi link này cho bạn thì bấm Từ chối.
      </p>

      <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3">
        <p className="text-[12px] font-semibold uppercase tracking-wider text-slate-500">Được làm</p>
        <ul className="mt-1.5 space-y-1 text-[13px] text-slate-700">
          {CAN_DO.map((line) => (
            <li key={line} className="flex gap-2">
              <span aria-hidden="true" className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
              {line}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[12px] font-semibold uppercase tracking-wider text-slate-500">Không làm được</p>
        <p className="mt-1 text-[13px] text-slate-700">Xoá bất cứ thứ gì; xem thu chi, khách hàng, nhân sự; đọc tin nhắn.</p>
      </div>

      <form action={decideMcpConnection} className="mt-6 flex flex-col gap-2">
        <input type="hidden" name="client_id" value={clientId} />
        <input type="hidden" name="redirect_uri" value={redirectUri} />
        <input type="hidden" name="response_type" value="code" />
        <input type="hidden" name="code_challenge" value={codeChallenge} />
        <input type="hidden" name="code_challenge_method" value="S256" />
        {state !== null && <input type="hidden" name="state" value={state} />}
        <button
          type="submit"
          name="decision"
          value="allow"
          className="h-10 rounded-lg bg-blue-600 text-[14px] font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-1"
        >
          Cho phép
        </button>
        <button
          type="submit"
          name="decision"
          value="deny"
          className="h-10 rounded-lg border border-slate-200 bg-white text-[14px] font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-1"
        >
          Từ chối
        </button>
      </form>
      <p className="mt-4 text-center text-[12px] text-slate-500">Ngắt bất cứ lúc nào ở Hồ sơ cá nhân → Ứng dụng đã kết nối.</p>
    </Card>
  );
}
