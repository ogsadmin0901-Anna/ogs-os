"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { discardChatUploads, requestChatUpload } from "@/actions/chat-attachments";
import { actionErrorMessage, localizeActionText } from "@/lib/action-error";
import {
  CHAT_MAX_ATTACHMENTS,
  chatFileProblem,
  chatFileRule,
  type ChatAttachmentKind,
  type ChatAttachmentView,
} from "@/lib/chat-attachments";
import { NO_MEDIA_INFO, probeMedia, putFileToR2, UploadAbortedError, type MediaInfo } from "./upload-io";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Khay tệp đang chờ gửi của 1 ô soạn tin: kiểm sơ bộ → xin presigned URL → PUT thẳng lên R2 (tiến độ, huỷ) → sẵn sàng
// gửi. Tệp đã tải mà không gửi (gỡ khỏi khay, gửi lỗi, đổi kênh, rời trang) được xoá khỏi R2 (best-effort).

const UPLOAD_FAILED = (t: Translate) => (t("khongTaiDuocTepLen"));
const MAX_REJECTS_SHOWN = 3;

export interface PendingUpload {
  localId: string;
  fileName: string;
  fileSize: number;
  kind: ChatAttachmentKind;
  mimeType: string;
  /** Object URL xem trước (ảnh / video) — sống tới khi khay bị huỷ (đổi kênh / đóng thread / rời trang). */
  previewUrl: string | null;
  status: "uploading" | "done";
  /** 0..1 */
  progress: number;
  key: string | null;
  media: MediaInfo;
}

export interface ChatUploads {
  items: PendingUpload[];
  /** Còn tệp đang tải → chưa cho gửi. */
  uploading: boolean;
  addFiles(files: File[]): void;
  remove(localId: string): void;
  /** Lấy các tệp đã tải xong để gửi (khay trống lại; ảnh xem trước vẫn sống cho tin lạc quan). */
  take(): PendingUpload[];
  /** Gửi lỗi / bỏ: xoá object R2 của các tệp này (best-effort). */
  discard(files: PendingUpload[]): void;
}

let localSeq = 0;
const nextLocalId = () => `local-${Date.now()}-${++localSeq}`;

const isListed = (list: readonly PendingUpload[], localId: string) => list.some((p) => p.localId === localId);

const fireDiscard = (keys: string[]) => {
  if (keys.length > 0) discardChatUploads(keys).catch((err) => console.error("[chat-files] xoá tệp không gửi thất bại:", err));
};

/** Tệp chờ gửi → dạng hiển thị của tin lạc quan (id tạm, xem bằng object URL). */
export function pendingToView(p: PendingUpload): ChatAttachmentView {
  return {
    id: p.localId,
    kind: p.kind,
    fileName: p.fileName,
    mimeType: p.mimeType,
    fileSize: p.fileSize,
    ...p.media,
    ...(p.previewUrl ? { previewUrl: p.previewUrl } : {}),
  };
}

/** Tệp chờ gửi → tham số attachments của sendMessage. */
export function pendingToSendInput(p: PendingUpload) {
  return { key: p.key ?? "", fileName: p.fileName, ...p.media };
}

export function useChatUploads(channelId: string): ChatUploads {
  const tUploadIo = useTranslations("components.chat.attachments.uploadIo");
  const t = useTranslations("components.chat.attachments.useChatUploads");
  const [items, setItems] = useState<PendingUpload[]>([]);
  const itemsRef = useRef<PendingUpload[]>([]);
  const aborters = useRef(new Map<string, () => void>());
  const previews = useRef(new Set<string>());

  const commit = useCallback((next: (prev: PendingUpload[]) => PendingUpload[]) => {
    itemsRef.current = next(itemsRef.current);
    setItems(itemsRef.current);
  }, []);
  const patch = useCallback(
    (localId: string, change: Partial<PendingUpload>) =>
      commit((prev) => prev.map((p) => (p.localId === localId ? { ...p, ...change } : p))),
    [commit],
  );

  const start = useCallback(
    async (item: PendingUpload, file: File) => {
      let key: string | null = null;
      try {
        const ticket = await requestChatUpload(channelId, { fileName: file.name, fileSize: file.size });
        key = ticket.key;
        if (!isListed(itemsRef.current, item.localId)) return fireDiscard([key]); // gỡ trong lúc chờ URL
        patch(item.localId, { fileName: ticket.fileName, mimeType: ticket.mimeType, key });
        const upload = putFileToR2(tUploadIo, ticket.uploadUrl, file, ticket.headers, (progress) => patch(item.localId, { progress }));
        aborters.current.set(item.localId, upload.abort);
        await upload.promise;
        if (!isListed(itemsRef.current, item.localId)) return fireDiscard([key]);
        patch(item.localId, { status: "done", progress: 1 });
      } catch (err) {
        if (err instanceof UploadAbortedError) return; // remove() đã dọn
        toast.error(`${file.name}: ${actionErrorMessage(err, UPLOAD_FAILED(t))}`);
        commit((prev) => prev.filter((p) => p.localId !== item.localId));
        if (key) fireDiscard([key]);
      } finally {
        aborters.current.delete(item.localId);
      }
    },
    [channelId, commit, patch, t, tUploadIo],
  );

  const addFiles = useCallback(
    (files: File[]) => {
      if (files.length === 0) return;
      const room = CHAT_MAX_ATTACHMENTS - itemsRef.current.length;
      const problems: string[] = [];
      if (files.length > room) problems.push(t("toiDaTepMoiTin", { CHAT_MAX_ATTACHMENTS }));
      const accepted: { item: PendingUpload; file: File }[] = [];
      for (const file of files.slice(0, Math.max(room, 0))) {
        const rawProblem = chatFileProblem(file.name, file.size);
        const problem = rawProblem ? localizeActionText(rawProblem) : null;
        const rule = chatFileRule(file.name);
        if (problem || !rule) {
          problems.push(`${file.name}: ${problem ?? t("khongHoTroLoaiTep")}`);
          continue;
        }
        const previewUrl = rule.kind === "FILE" ? null : URL.createObjectURL(file);
        if (previewUrl) previews.current.add(previewUrl);
        const item: PendingUpload = {
          localId: nextLocalId(),
          fileName: file.name,
          fileSize: file.size,
          kind: rule.kind,
          mimeType: rule.mime,
          previewUrl,
          status: "uploading",
          progress: 0,
          key: null,
          media: NO_MEDIA_INFO,
        };
        accepted.push({ item, file });
      }
      if (problems.length > 0) {
        const more = problems.length > MAX_REJECTS_SHOWN ? t("vaTepKhac", { value: problems.length - MAX_REJECTS_SHOWN }) : "";
        toast.error(problems.slice(0, MAX_REJECTS_SHOWN).join("\n") + more);
      }
      if (accepted.length === 0) return;
      commit((prev) => [...prev, ...accepted.map((a) => a.item)]);
      for (const { item, file } of accepted) {
        if (item.previewUrl && item.kind !== "FILE") {
          void probeMedia(item.kind, item.previewUrl).then((media) => patch(item.localId, { media }));
        }
        void start(item, file);
      }
    },
    [commit, patch, start, t],
  );

  const releasePreview = useCallback((url: string | null) => {
    if (!url) return;
    URL.revokeObjectURL(url);
    previews.current.delete(url);
  }, []);

  const remove = useCallback(
    (localId: string) => {
      const item = itemsRef.current.find((p) => p.localId === localId);
      if (!item) return;
      commit((prev) => prev.filter((p) => p.localId !== localId));
      aborters.current.get(localId)?.();
      if (item.key) fireDiscard([item.key]);
      releasePreview(item.previewUrl);
    },
    [commit, releasePreview],
  );

  const take = useCallback(() => {
    const ready = itemsRef.current.filter((p) => p.status === "done" && p.key);
    commit(() => []);
    return ready;
  }, [commit]);

  const discard = useCallback((files: PendingUpload[]) => {
    fireDiscard(files.flatMap((f) => (f.key ? [f.key] : [])));
  }, []);

  // Đổi kênh / đóng thread / rời trang: huỷ tải, xoá tệp chưa gửi, thu hồi ảnh xem trước.
  useEffect(() => {
    const aborts = aborters.current;
    const urls = previews.current;
    return () => {
      const leftover = itemsRef.current;
      itemsRef.current = [];
      setItems([]);
      for (const abort of aborts.values()) abort();
      aborts.clear();
      fireDiscard(leftover.flatMap((p) => (p.key ? [p.key] : [])));
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, [channelId]);

  const uploading = items.some((p) => p.status === "uploading");
  return useMemo(
    () => ({ items, uploading, addFiles, remove, take, discard }),
    [items, uploading, addFiles, remove, take, discard],
  );
}
