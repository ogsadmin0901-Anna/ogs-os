// Ghi biên bản họp (OGS-165) — khách ngoài OGS. THUẦN, test: guests-model.test.ts.
// Khách ngoài = người tham gia có email KHÔNG thuộc tên miền nội bộ (MEETING_INTERNAL_EMAIL_DOMAINS, mặc định "ogs.vn"; nhiều tên
// miền cách nhau bằng dấu phẩy). Tên miền con của tên miền nội bộ (vd "hn.ogs.vn") vẫn là nội bộ. Người không có email → không xét.

export const DEFAULT_INTERNAL_DOMAINS: readonly string[] = ["ogs.vn"];

/** Danh sách tên miền nội bộ từ biến môi trường (chữ thường, bỏ "@" / khoảng trắng). Rỗng → mặc định. */
export function parseInternalDomains(raw: string | null | undefined): string[] {
  const domains = (raw ?? "")
    .split(",")
    .map((d) => d.trim().toLowerCase().replace(/^@+/, ""))
    .filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d));
  return domains.length > 0 ? [...new Set(domains)] : [...DEFAULT_INTERNAL_DOMAINS];
}

function domainOf(email: string): string | null {
  const at = email.lastIndexOf("@");
  if (at <= 0 || at === email.length - 1) return null;
  return email.slice(at + 1).toLowerCase();
}

export function isInternalEmail(email: string, domains: readonly string[]): boolean {
  const domain = domainOf(email.trim());
  if (!domain) return true;
  return domains.some((d) => domain === d || domain.endsWith(`.${d}`));
}

/** Email khách ngoài (chữ thường, không trùng, giữ thứ tự). */
export function externalGuestEmails(emails: readonly (string | null | undefined)[], domains: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of emails) {
    const email = raw?.trim().toLowerCase();
    if (!email || !email.includes("@") || isInternalEmail(email, domains) || out.includes(email)) continue;
    out.push(email);
  }
  return out;
}
