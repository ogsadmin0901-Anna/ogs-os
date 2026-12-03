import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { db } from "@/lib/db";
import { r2, R2_BUCKET, R2_PUBLIC_URL } from "@/lib/r2";

// File đính kèm của Goal trên R2 (server-only; KHÔNG "use server" — export ở đây không thành endpoint).

/** Key R2 của file goal từ public URL — null nếu URL không thuộc thư mục goals/ của bucket. */
export function goalFileKey(fileUrl: string): string | null {
  const base = `${R2_PUBLIC_URL}/`;
  if (!fileUrl.startsWith(base)) return null;
  const key = fileUrl.slice(base.length);
  // goals/<goalId>/<file> (mới) hoặc goals/<file> (file cũ trước khi có thư mục theo goal)
  const parts = key.split("/");
  if (parts[0] !== "goals" || parts.length < 2 || parts.length > 3) return null;
  if (!parts.slice(1).every((p) => p.length > 0)) return null;
  return key;
}

/** Xoá object R2 (best-effort) của các URL không còn bản ghi Attachment nào trỏ tới. */
export async function deleteOrphanGoalFiles(fileUrls: string[]): Promise<void> {
  for (const url of new Set(fileUrls)) {
    const key = goalFileKey(url);
    if (!key) continue;
    const refs = await db.attachment.count({ where: { fileUrl: url } });
    if (refs > 0) continue;
    await r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key })).catch(() => {});
  }
}
