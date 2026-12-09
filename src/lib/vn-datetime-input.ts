// Ô <input type="datetime-local"> theo giờ Việt Nam (GMT+7) — không phụ thuộc múi giờ của trình duyệt (OGS-35: "nhắc lúc").

const VN_OFFSET_MS = 7 * 3_600_000;
const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** Thời điểm → "YYYY-MM-DDTHH:mm" giờ VN; null / lỗi → "". */
export function toVnLocalInput(instant: Date | string | null | undefined): string {
  if (!instant) return "";
  const d = new Date(instant);
  if (Number.isNaN(d.getTime())) return "";
  return new Date(d.getTime() + VN_OFFSET_MS).toISOString().slice(0, 16);
}

/** "YYYY-MM-DDTHH:mm" (giờ VN) → ISO có +07:00; rỗng / sai dạng → null. */
export function fromVnLocalInput(value: string): string | null {
  const m = LOCAL_RE.exec(value.trim());
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+07:00`;
  return Number.isNaN(new Date(iso).getTime()) ? null : iso;
}

/** Hiện "dd/mm/yyyy HH:mm" giờ VN. */
export function formatVnDateTime(instant: Date | string | null | undefined): string {
  const local = toVnLocalInput(instant);
  if (!local) return "";
  return `${local.slice(8, 10)}/${local.slice(5, 7)}/${local.slice(0, 4)} ${local.slice(11, 16)}`;
}
