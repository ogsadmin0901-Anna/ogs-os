// Nội dung tin nhắn riêng (chat DM) bot gửi cho người về 1 task. THUẦN — có test.
// Tin chat là chữ thường (khung chat tự nhận link), nên không dùng Markdown / HTML ở đây.

/** Độ dài tối đa phần lời của bot (chưa tính dòng mã task + link do server thêm). */
export const AGENT_MESSAGE_MAX_LENGTH = 2000;

export interface TaskRef {
  /** Mã người dùng thấy (OGS-331): TASK-#### (việc con: của việc cha); null = không có mã TASK → chỉ ghi tên. Không dùng khoá KEY-n. */
  code: string | null;
  /** Là việc con: dòng ghi "TASK-<cha> › <tên việc con>". */
  sub?: boolean;
  title: string;
  /** Link mở task (tuyệt đối nếu biết gốc URL QMS, không thì đường dẫn tương đối). */
  url: string;
}

/**
 * Lời của bot + dòng cuối "📌 TASK-0012 · Tiêu đề" (việc con "📌 TASK-0012 › Tên việc con"; không có mã "📌 Tiêu đề") và link task —
 * người nhận bấm vào là tới đúng task.
 */
export function buildTaskMessage(text: string, task: TaskRef): string {
  const body = text.trim();
  if (!body) throw new Error("Tin nhắn trống");
  if (body.length > AGENT_MESSAGE_MAX_LENGTH) throw new Error(`Tin nhắn tối đa ${AGENT_MESSAGE_MAX_LENGTH} ký tự`);
  const title = task.title.replace(/\s+/g, " ").trim().slice(0, 200);
  const label = task.code ? `${task.code} ${task.sub ? "›" : "·"} ${title}` : title;
  return `${body}\n\n📌 ${label}\n${task.url}`;
}

/** Độ dài tối đa tin nhắn riêng KHÔNG gắn task (bản tin quản lý — POST /api/agent/v1/messages). Chat cho tới 10.000 ký tự. */
export const AGENT_DIRECT_MESSAGE_MAX_LENGTH = 6000;

/** Tin nhắn riêng không gắn task: chỉ bỏ khoảng trắng 2 đầu, giữ nguyên xuống dòng. */
export function buildDirectMessage(text: string): string {
  const body = text.trim();
  if (!body) throw new Error("Tin nhắn trống");
  if (body.length > AGENT_DIRECT_MESSAGE_MAX_LENGTH) throw new Error(`Tin nhắn tối đa ${AGENT_DIRECT_MESSAGE_MAX_LENGTH} ký tự`);
  return body;
}

/** Link task: `/spaces/<space>/work-items/<id>`, có gốc URL (NEXTAUTH_URL) thì thành link tuyệt đối. */
export function taskUrl(base: string | undefined | null, spaceId: string, workItemId: string): string {
  const path = `/spaces/${spaceId}/work-items/${workItemId}`;
  const root = base?.trim().replace(/\/+$/, "");
  return root ? `${root}${path}` : path;
}
