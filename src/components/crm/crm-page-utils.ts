// Kiểu dùng chung cho trang CRM phía server (tham số URL, người trong ô PIC).

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Người trong ô chọn PIC của trang CRM. */
export interface CrmPerson {
  id: string;
  name: string;
  avatarUrl?: string | null;
}
