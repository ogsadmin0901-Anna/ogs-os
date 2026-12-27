import "server-only";
import { randomBytes } from "node:crypto";
import { CopyObjectCommand } from "@aws-sdk/client-s3";
import { addComment } from "@/actions/comments";
import { sendMessage } from "@/actions/chat";
import { AgentApiError } from "@/lib/agent/api";
import { markdownToHtml } from "@/lib/agent/markdown";
import { taskUrl } from "@/lib/agent/message-format";
import { resolveTaskRef } from "@/lib/agent/task-ref";
import {
  DEMO_NO_PENDING_REASON,
  DEMO_NO_ROUTE_REASON,
  DEMO_PENDING_EXPIRED_REASON,
  DEMO_PENDING_FILE_GONE_REASON,
  buildDemoMessage,
  previousDemoMatchers,
  demoPostedComment,
  demoReplacedComment,
  demoReplacedLine,
  demoVideoMaxAgeMs,
  isDemoPendingExpired,
  parseDemoRequest,
  pickDemoRoute,
  type DemoRouteChoice,
} from "@/lib/agent/demo-model";
import { assertWorkItemAccess, type AuthzSession } from "@/lib/authz";
import { chatFileProblem, fileExtension } from "@/lib/chat-attachments";
import { chatKeyPrefix, deleteChatObjects, verifyChatUploads } from "@/lib/chat-attachments-server";
import { db } from "@/lib/db";
import { r2, R2_BUCKET, R2_PUBLIC_URL } from "@/lib/r2";
import { displayFileName, keySafeFileName } from "@/lib/upload-route";

// POST /api/agent/v1/tasks/<mã>/demo — bot Tester gửi video demo (đã tải lên việc qua …/attachments/video-upload + video-complete) vào
// group chat của sản phẩm (spec docs/superpowers/specs/2026-11-23-demo-video-group-chat-design.md). Luật thuần: demo-model.ts.
//  - Quyền: bot SỬA được việc (assertWorkItemAccess edit — như tải video lên việc). Chỉ việc chính (không subtask). File phải là video webm / mp4 của CHÍNH việc đó.
//  - Group: bảng ghép demo_channel_route — sản phẩm của việc → của Epic cha → của dự án → repo việc khai → mặc định. Không có → 409.
//  - Video: chép object R2 sang khoá chat `chat/<channelId>/<ms>-<hex>-<tên>` (ChatAttachment.fileKey UNIQUE + xoá tin nhắn xoá object
//    → không dùng chung object với đính kèm việc), rồi gửi qua sendMessage như người thật (kiểm lại file, NOTIFY realtime, push).
//  - Bot chưa ở trong kênh → tự thêm làm thành viên thường (kênh riêng tư cũng vậy — admin đã chọn kênh này ở bảng ghép).
//  - Đã có tin demo của việc trong kênh đích (tin gốc do bot gửi) → THAY video của tin đó bằng video mới + sửa chữ (owner 2026-11-25:
//    "có video mới thì replace trong group chat"), không gửi tin thứ 2; khoá theo việc (advisory lock) để 2 lượt gửi không chồng nhau.
//  - Sau khi gửi / thay: 1 bình luận trên việc (lỗi bình luận chỉ ghi log — tin đã gửi).
//  - Quy trình KHÔNG có Tester (spec "Bổ sung 23/11"): Dev gọi /demo { defer: true } → lưu bản chờ demo_pending (video ≤ 3 ngày);
//    Review ĐẠT / Dev gộp xong gọi …/demo/send-pending → gửi y như trên (postDemo dùng chung), gửi xong xoá bản chờ; quá 3 ngày → bỏ.

const VIDEO_EXT: Readonly<Record<string, string>> = { "video/webm": "webm", "video/mp4": "mp4" };
/** Khoá + chép R2 + gửi tin nằm trong 1 transaction giữ khoá — chép video ≤ 100 MB trên R2 thường vài giây. */
const LOCK_TX_TIMEOUT_MS = 120_000;
const LOCK_TX_MAX_WAIT_MS = 10_000;

export interface DemoPosted {
  channel: { id: string; name: string };
  messageId: string;
  /** true = thay video trong tin demo cũ của việc (không gửi tin mới). */
  replaced: boolean;
}

interface DemoTask {
  id: string;
  /** Khoá KEY-n (hoặc mã bot gửi lên) — chỉ để ghi log. */
  code: string;
  /** Khoá KEY-n của việc — chỉ để nhận ra tin demo cũ gửi trước OGS-331. */
  legacyKey: string | null;
  /** Mã người dùng thấy trong tin Chat (TASK-####), null = chưa có mã. */
  displayCode: string | null;
  title: string;
  spaceId: string | null;
  productIds: (string | null | undefined)[];
  repoKeys: string[];
}

async function loadDemoTask(session: AuthzSession, code: string): Promise<DemoTask> {
  const ref = await resolveTaskRef(session, code);
  if (ref.kind !== "workItem") throw new AgentApiError(400, "Demo chỉ gửi cho việc chính, không gửi cho subtask");
  // Gửi demo = ghi ra ngoài việc (group chat) → cùng cửa với tải video lên việc: bot phải SỬA được việc, không chỉ đọc.
  await assertWorkItemAccess(session, ref.id, "edit");
  const projectProduct = { select: { project: { select: { productId: true } } } } as const;
  const item = await db.workItem.findUnique({
    where: { id: ref.id },
    select: {
      id: true,
      title: true,
      taskNumber: true,
      taskCode: true,
      spaceId: true,
      productId: true,
      repoKeys: true,
      space: { select: { key: true } },
      projectGroup: projectProduct,
      parent: { select: { productId: true, projectGroup: projectProduct } },
    },
  });
  if (!item) throw new AgentApiError(404, "Task không tồn tại hoặc bạn không có quyền xem");
  return {
    id: item.id,
    code: item.space?.key && item.taskNumber ? `${item.space.key}-${item.taskNumber}` : code.trim().toUpperCase(),
    legacyKey: item.space?.key && item.taskNumber ? `${item.space.key}-${item.taskNumber}` : null,
    displayCode: item.taskCode || null,
    title: item.title,
    spaceId: item.spaceId,
    // Sản phẩm của việc → của Epic cha → dự án của Epic cha → dự án của chính việc (việc là Epic).
    productIds: [item.productId, item.parent?.productId, item.parent?.projectGroup?.project.productId, item.projectGroup?.project.productId],
    repoKeys: item.repoKeys,
  };
}

async function chooseRoute(task: DemoTask): Promise<DemoRouteChoice> {
  const rows = await db.demoChannelRoute.findMany({
    select: { kind: true, refKey: true, channelId: true, channel: { select: { name: true, type: true } } },
  });
  const choice = pickDemoRoute(
    task,
    rows.map((r) => ({ kind: r.kind, refKey: r.refKey, channelId: r.channelId, channelName: r.channel.name, channelType: r.channel.type })),
  );
  if (!choice) throw new AgentApiError(409, DEMO_NO_ROUTE_REASON);
  return choice;
}

interface DemoVideo {
  sourceKey: string;
  fileName: string;
  ext: string;
  mimeType: string;
}

/**
 * Video demo của chính việc. `maxAgeMs` = phải tải lên trong chừng này (demoVideoMaxAgeMs: gửi ngay 6 giờ, lưu chờ 3 ngày) — không đem
 * file cũ của việc đi gửi lại. null = không giới hạn (gửi bản chờ: tuổi đã kiểm lúc lưu, bản chờ có hạn riêng 3 ngày).
 */
async function loadDemoVideo(workItemId: string, attachmentId: string, maxAgeMs: number | null): Promise<DemoVideo> {
  const att = await db.attachment.findFirst({
    where: { id: attachmentId, workItemId, ...(maxAgeMs !== null && { createdAt: { gte: new Date(Date.now() - maxAgeMs) } }) },
    select: { fileName: true, fileUrl: true, fileSize: true, mimeType: true },
  });
  if (!att) throw new AgentApiError(404, "Không thấy file video này trong việc (tải lên qua …/attachments/video-upload + video-complete trước)");
  const ext = VIDEO_EXT[att.mimeType];
  if (!ext) throw new AgentApiError(415, "File demo phải là video .webm hoặc .mp4");
  const prefix = `${R2_PUBLIC_URL}/`;
  const sourceKey = att.fileUrl.startsWith(prefix) ? att.fileUrl.slice(prefix.length) : "";
  if (!sourceKey.startsWith("tasks/") || sourceKey.includes("..")) throw new AgentApiError(400, "File này không nằm trong kho đính kèm việc");
  const shown = displayFileName(att.fileName);
  const fileName = fileExtension(shown) === ext ? shown : `demo.${ext}`;
  const problem = chatFileProblem(fileName, att.fileSize);
  if (problem) throw new AgentApiError(413, `Không gửi được vào chat: ${problem}`);
  return { sourceKey, fileName, ext, mimeType: att.mimeType };
}

/** Chép video sang khoá chat của kênh (người tải = bot — sendMessage kiểm lại đúng như file người gửi). */
async function copyToChat(video: DemoVideo, channelId: string, botId: string): Promise<string> {
  const key = `${chatKeyPrefix(channelId)}${Date.now()}-${randomBytes(16).toString("hex")}-${keySafeFileName(video.fileName, video.ext)}`;
  try {
    await r2.send(
      new CopyObjectCommand({
        Bucket: R2_BUCKET,
        Key: key,
        CopySource: encodeURI(`${R2_BUCKET}/${video.sourceKey}`),
        MetadataDirective: "REPLACE",
        ContentType: video.mimeType,
        ContentDisposition: "inline",
        Metadata: { uploader: botId },
      }),
    );
  } catch (err) {
    console.error("[agent-demo] chép video sang chat thất bại:", video.sourceKey, err);
    throw new AgentApiError(502, "Không chép được video sang chat, thử lại sau");
  }
  return key;
}

/** Gỡ thành viên tạm của bot (lỗi chỉ log). */
async function removeMember(channelId: string, userId: string): Promise<void> {
  await db.channelMember.deleteMany({ where: { channelId, userId } }).catch((err: unknown) => {
    console.error("[agent-demo] không gỡ được bot khỏi group sau khi gửi demo:", channelId, err);
  });
}

interface PreviousDemo {
  id: string;
  fileKeys: string[];
}

/** Tin demo gốc mới nhất của việc trong kênh đích (do bot gửi — người gõ cùng đầu câu không tính). Gọi khi đang giữ khoá của việc. */
async function findPreviousDemo(route: DemoRouteChoice, task: DemoTask, url: string): Promise<PreviousDemo | null> {
  const matchers = previousDemoMatchers(task.displayCode, task.legacyKey, url);
  if (matchers.length === 0) return null;
  const last = await db.chatMessage.findFirst({
    where: {
      channelId: route.channelId,
      parentId: null,
      OR: matchers.map((m) => ({ AND: [{ content: { startsWith: m.prefix } }, ...(m.contains ? [{ content: { contains: m.contains } }] : [])] })),
      author: { agentTokens: { some: {} } },
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, attachments: { select: { fileKey: true } } },
  });
  return last ? { id: last.id, fileKeys: last.attachments.map((a) => a.fileKey) } : null;
}

/**
 * Thay video của tin demo cũ: chép video mới sang khoá chat, kiểm như tệp người gửi (verifyChatUploads), rồi 1 transaction: gỡ đính kèm
 * cũ + gắn đính kèm mới + sửa chữ (editedAt) — trigger chat_message báo edit_message, máy đang mở group nhận video mới ngay. Object cũ
 * xoá sau khi commit (lỗi chỉ ghi log).
 */
async function replaceDemoVideo(previous: PreviousDemo, channelId: string, botId: string, video: DemoVideo, content: string): Promise<string> {
  const key = await copyToChat(video, channelId, botId);
  try {
    const [file] = await verifyChatUploads(channelId, botId, [{ key, fileName: video.fileName }]);
    if (!file) throw new AgentApiError(502, "Không kiểm được video vừa chép sang chat");
    await db.$transaction([
      db.chatAttachment.deleteMany({ where: { messageId: previous.id } }),
      db.chatAttachment.create({ data: { ...file, messageId: previous.id, channelId, uploaderId: botId } }),
      db.chatMessage.update({ where: { id: previous.id }, data: { content, editedAt: new Date() } }),
    ]);
  } catch (err) {
    await deleteChatObjects([key]);
    throw err;
  }
  await deleteChatObjects(previous.fileKeys);
  return previous.id;
}

/**
 * Chép video sang chat rồi gửi tin như người thật. Bot chỉ là thành viên TẠM trong lúc gửi (sendMessage cần thành viên) rồi gỡ ngay —
 * không để bot ở lại đọc group riêng tư (GET /groups/inbox trả tin của mọi group bot là thành viên). Bot vốn đã là thành viên thì giữ nguyên.
 */
async function sendAsTemporaryMember(channelId: string, botId: string, video: DemoVideo, content: string): Promise<string> {
  const wasMember = (await db.channelMember.count({ where: { channelId, userId: botId } })) > 0;
  if (!wasMember) await db.channelMember.create({ data: { channelId, userId: botId } });
  const key = await copyToChat(video, channelId, botId).catch(async (err: unknown) => {
    if (!wasMember) await removeMember(channelId, botId);
    throw err;
  });
  try {
    const message = await sendMessage({ channelId, content, attachments: [{ key, fileName: video.fileName }] });
    return message.id;
  } catch (err) {
    await deleteChatObjects([key]);
    throw err;
  } finally {
    if (!wasMember) await removeMember(channelId, botId);
  }
}

/** Bản chờ đang gửi: nhận ra bằng lúc lưu (Dev quay lại → bản mới có createdAt khác). */
interface PendingRef {
  createdAt: Date;
}

/** Bản chờ còn đúng là bản đã đọc? Gọi khi đang giữ khoá — lượt gọi sau (Review + Dev cùng gọi) thấy bản chờ đã bị xoá → 404. */
async function assertStillPending(workItemId: string, pending: PendingRef): Promise<void> {
  const current = await db.demoPending.findUnique({ where: { workItemId }, select: { createdAt: true } });
  if (!current) throw new AgentApiError(404, DEMO_NO_PENDING_REASON);
  if (current.createdAt.getTime() !== pending.createdAt.getTime()) {
    throw new AgentApiError(409, "Demo chờ gửi vừa được thay bằng bản quay mới — gọi lại để gửi bản mới");
  }
}

/** Xoá đúng bản chờ đã đọc (không xoá bản mới hơn nếu Dev vừa quay lại). */
async function dropPending(workItemId: string, pending: PendingRef): Promise<void> {
  await db.demoPending.deleteMany({ where: { workItemId, createdAt: pending.createdAt } });
}

interface DemoSend {
  botId: string;
  task: DemoTask;
  video: DemoVideo;
  summary: string;
  route: DemoRouteChoice;
  /** Có = đang gửi bản chờ: kiểm còn bản chờ trong khoá, gửi xong xoá bản chờ (vẫn trong khoá). */
  pending?: PendingRef;
}

/** Gửi demo (dùng chung cho gửi ngay và gửi bản chờ): khoá theo việc → chống trùng → gửi → bình luận trên việc. */
async function postDemo(send: DemoSend): Promise<DemoPosted> {
  const { botId, task, video, route, pending } = send;
  const url = task.spaceId ? taskUrl(process.env.NEXTAUTH_URL, task.spaceId, task.id) : "";
  const content = buildDemoMessage({ code: task.displayCode, title: task.title, summary: send.summary, url });

  // Khoá theo việc: 2 lượt gửi chồng nhau (bộ chạy thử lại khi quá giờ chờ; Review + Dev cùng gọi send-pending) — lượt sau thấy kết quả
  // của lượt trước rồi mới quyết.
  const sent = await db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`agent-demo:${task.id}`}))`;
      if (pending) await assertStillPending(task.id, pending);
      const previous = await findPreviousDemo(route, task, url);
      const id = previous
        ? await replaceDemoVideo(previous, route.channelId, botId, video, `${content}\n${demoReplacedLine(new Date())}`)
        : await sendAsTemporaryMember(route.channelId, botId, video, content);
      // Tin đã gửi / đã thay: không xoá được bản chờ chỉ ghi log (lượt gọi lại thay video thêm 1 lần, không gửi tin thứ 2).
      if (pending) {
        await dropPending(task.id, pending).catch((err: unknown) => {
          console.error("[agent-demo] đã gửi demo chờ nhưng không xoá được bản chờ:", task.code, err);
        });
      }
      return { id, replaced: previous !== null };
    },
    { timeout: LOCK_TX_TIMEOUT_MS, maxWait: LOCK_TX_MAX_WAIT_MS },
  );

  try {
    const note = sent.replaced ? demoReplacedComment(route.channelName) : demoPostedComment(route.channelName);
    await addComment({ content: markdownToHtml(note), workItemId: task.id });
  } catch (err) {
    console.error("[agent-demo] đã gửi demo nhưng không ghi được bình luận:", task.code, err);
  }
  return { channel: { id: route.channelId, name: route.channelName }, messageId: sent.id, replaced: sent.replaced };
}

export interface DemoDeferred {
  deferred: true;
}

/**
 * POST …/demo: gửi ngay demo của việc `code` vào group theo bảng ghép; `defer: true` (Dev quay thay Tester) → chỉ lưu / thay bản chờ
 * gửi (video ≤ 3 ngày thay vì 6 giờ), gửi sau qua sendPendingDemo.
 */
export async function postTaskDemo(session: AuthzSession, code: string, body: unknown): Promise<DemoPosted | DemoDeferred> {
  const parsed = parseDemoRequest(body);
  if (!parsed.ok) throw new AgentApiError(400, parsed.error);
  const { attachmentId, summary, defer } = parsed.value;
  const botId = session.user.id;
  const task = await loadDemoTask(session, code);
  const video = await loadDemoVideo(task.id, attachmentId, demoVideoMaxAgeMs(defer));
  if (defer) {
    // createdAt đặt tường minh (độ chính xác ms như Prisma đọc ra) — send-pending nhận ra bản chờ bằng mốc này.
    const createdAt = new Date();
    const data = { attachmentId, summary, createdById: botId, createdAt };
    await db.demoPending.upsert({ where: { workItemId: task.id }, create: { workItemId: task.id, ...data }, update: data });
    return { deferred: true };
  }
  const route = await chooseRoute(task);
  return postDemo({ botId, task, video, summary, route });
}

/** Lỗi cố định của bản chờ (file mất / không hợp lệ, không có group) → bỏ bản chờ rồi báo lỗi; lỗi tạm thời giữ để gọi lại. */
async function dropOnPermanent<T>(task: DemoTask, pending: PendingRef, run: () => Promise<T>, isPermanent: (err: AgentApiError) => boolean): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof AgentApiError && isPermanent(err)) await dropPending(task.id, pending);
    throw err;
  }
}

/**
 * POST …/demo/send-pending: gửi demo chờ của việc (Review ĐẠT / Dev gộp xong) đúng như gửi ngay, gửi xong xoá bản chờ.
 * Không có bản chờ → 404 DEMO_NO_PENDING_REASON. Quá 3 ngày / video không còn → xoá bản chờ, 404 kèm lý do. Không có group → xoá, 409.
 * Lỗi chép / gửi → giữ bản chờ. Đã có tin demo của việc trong group → thay video của tin đó.
 */
export async function sendPendingDemo(session: AuthzSession, code: string): Promise<DemoPosted> {
  const task = await loadDemoTask(session, code);
  const row = await db.demoPending.findUnique({ where: { workItemId: task.id } });
  if (!row) throw new AgentApiError(404, DEMO_NO_PENDING_REASON);
  const pending: PendingRef = { createdAt: row.createdAt };
  if (isDemoPendingExpired(row.createdAt, new Date())) {
    await dropPending(task.id, pending);
    throw new AgentApiError(404, DEMO_PENDING_EXPIRED_REASON);
  }
  const video = await dropOnPermanent(
    task,
    pending,
    () =>
      loadDemoVideo(task.id, row.attachmentId, null).catch((err: unknown) => {
        throw err instanceof AgentApiError && err.status === 404 ? new AgentApiError(404, DEMO_PENDING_FILE_GONE_REASON) : err;
      }),
    () => true,
  );
  const route = await dropOnPermanent(task, pending, () => chooseRoute(task), (err) => err.status === 409);
  return postDemo({ botId: session.user.id, task, video, summary: row.summary, route, pending });
}

/** DELETE …/demo: bỏ demo chờ gửi của việc (bản Dev quay trước khi sửa theo góp ý mới). Không có bản chờ → { dropped: false }. */
export async function dropPendingDemo(session: AuthzSession, code: string): Promise<{ dropped: boolean }> {
  const task = await loadDemoTask(session, code);
  const { count } = await db.demoPending.deleteMany({ where: { workItemId: task.id } });
  return { dropped: count > 0 };
}
