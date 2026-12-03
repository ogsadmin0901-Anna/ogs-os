import { Node, mergeAttributes } from "@tiptap/core";
import Image from "@tiptap/extension-image";
import Link from "@tiptap/extension-link";
import { FILE_CHIP_CLASS, isAllowedMediaUrl } from "@/lib/rich-media";

// Extension TipTap có kiểm URL — ProseMirror chỉ giữ node / attribute khai báo ở đây khi parse HTML đã lưu, nên đây
// chính là bộ lọc HTML của mô tả / bình luận (mọi nơi hiển thị đều đi qua RichTextEditor, không có innerHTML):
//  - <img src> / <video src>: chỉ file trên R2 của app (`origin`), ảnh / video lạ (data:, domain ngoài…) bị bỏ hẳn.
//  - <a href>: luật của TipTap Link (chặn javascript:, data:…); target / rel luôn an toàn; class chỉ giữ chip tệp.

// Link luôn mở tab mới an toàn — BỎ QUA target/rel trong HTML đã lưu (chặn rel="opener" → reverse tabnabbing).
export const SAFE_REL = "noopener noreferrer nofollow";

export const SafeLink = Link.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      target: { default: "_blank", parseHTML: () => "_blank" },
      rel: { default: SAFE_REL, parseHTML: () => SAFE_REL },
      // Chỉ giữ class đánh dấu chip tệp — không để HTML lưu sẵn chèn class tuỳ ý (vd phủ kín màn hình).
      class: {
        default: null,
        parseHTML: (element: HTMLElement) => (element.classList.contains(FILE_CHIP_CLASS) ? FILE_CHIP_CLASS : null),
        renderHTML: (attributes: { class?: unknown }) => (attributes.class === FILE_CHIP_CLASS ? { class: FILE_CHIP_CLASS } : {}),
      },
    };
  },
});

const IMAGE_CLASS = "rounded-md max-w-full h-auto";
const VIDEO_CLASS = "my-2 block max-h-[480px] w-full max-w-full rounded-md bg-black";

/** Ảnh chỉ từ R2 của app. Bỏ input rule `![](url)` (chèn URL tuỳ ý) — ảnh chỉ vào qua upload. */
export function createSafeImage(origin: string) {
  return Image.extend({
    parseHTML() {
      return [{ tag: "img[src]", getAttrs: (element) => (isAllowedMediaUrl(element.getAttribute("src"), origin) ? null : false) }];
    },
    renderHTML({ HTMLAttributes }) {
      const src = isAllowedMediaUrl(HTMLAttributes.src, origin) ? HTMLAttributes.src : null;
      return ["img", mergeAttributes(this.options.HTMLAttributes, { ...HTMLAttributes, src })];
    },
    addInputRules() {
      return [];
    },
  }).configure({ inline: false, allowBase64: false, HTMLAttributes: { class: IMAGE_CLASS } });
}

/** <video controls> phát file mp4 / webm trên R2 của app. */
export function createVideo(origin: string) {
  const allowedSrc = (src: unknown) => (isAllowedMediaUrl(src, origin) ? src : null);
  return Node.create({
    name: "video",
    group: "block",
    atom: true,
    draggable: true,
    addAttributes() {
      return {
        src: { default: null },
        title: { default: null },
      };
    },
    parseHTML() {
      return [
        { tag: "video[src]", getAttrs: (element) => (allowedSrc(element.getAttribute("src")) ? null : false) },
        {
          tag: "video",
          getAttrs: (element) => {
            const src = allowedSrc(element.querySelector("source[src]")?.getAttribute("src"));
            return src ? { src } : false;
          },
        },
      ];
    },
    renderHTML({ HTMLAttributes }) {
      return [
        "video",
        mergeAttributes(
          { controls: "", preload: "metadata", playsinline: "", class: VIDEO_CLASS },
          { ...HTMLAttributes, src: allowedSrc(HTMLAttributes.src) },
        ),
      ];
    },
  });
}
