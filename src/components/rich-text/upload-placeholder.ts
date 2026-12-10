import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { EditorMediaType } from "@/lib/rich-media";
import type { Translate } from "@/i18n/translate";

// Ô "đang tải lên" trong ô soạn thảo: widget decoration (KHÔNG nằm trong tài liệu → lưu giữa chừng cũng không dính vào
// HTML), tự dời theo các thay đổi xung quanh. Upload xong → chèn ảnh / video / chip đúng chỗ widget rồi gỡ widget;
// lỗi → chỉ gỡ widget. Người dùng xoá đoạn chứa widget → không chèn nữa.

type PlaceholderAction = { add: { id: string; pos: number; element: HTMLElement } } | { remove: string };

const placeholderKey = new PluginKey<DecorationSet>("uploadPlaceholder");

export const UploadPlaceholder = Extension.create({
  name: "uploadPlaceholder",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: placeholderKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, set) {
            const next = set.map(tr.mapping, tr.doc);
            const action = tr.getMeta(placeholderKey) as PlaceholderAction | undefined;
            if (!action) return next;
            if ("add" in action) {
              const { id, pos, element } = action.add;
              return next.add(tr.doc, [Decoration.widget(pos, element, { id, key: id, side: -1, ignoreSelection: true })]);
            }
            return next.remove(next.find(undefined, undefined, (spec) => spec.id === action.remove));
          },
        },
        props: {
          decorations: (state) => placeholderKey.getState(state),
        },
      }),
    ];
  },
});

export function addPlaceholder(tr: Transaction, id: string, pos: number, element: HTMLElement): Transaction {
  return tr.setMeta(placeholderKey, { add: { id, pos, element } } satisfies PlaceholderAction);
}

export function removePlaceholder(tr: Transaction, id: string): Transaction {
  return tr.setMeta(placeholderKey, { remove: id } satisfies PlaceholderAction);
}

/** Vị trí hiện tại của widget `id`; null khi widget đã mất (đoạn chứa nó bị xoá). */
export function findPlaceholder(state: EditorState, id: string): number | null {
  const found = placeholderKey.getState(state)?.find(undefined, undefined, (spec) => spec.id === id);
  return found && found.length > 0 ? found[0].from : null;
}

const LABEL = (t: Translate): Record<EditorMediaType, string> => ({ image: t("dangTaiAnh"), video: t("dangTaiVideo"), file: t("dangTaiTep") });

/** DOM của widget + hàm cập nhật % (gán thẳng vào DOM, không qua transaction). Chỉ dùng textContent — không innerHTML. */
export function createPlaceholderElement(t: Translate, fileName: string, type: EditorMediaType): { element: HTMLElement; setProgress: (fraction: number) => void } {
  const element = document.createElement("span");
  element.className =
    "rte-upload mx-0.5 inline-flex max-w-full items-center gap-2 rounded-md border border-dashed border-blue-300 bg-blue-50 px-2 py-1 align-middle text-[12px] text-blue-800";
  element.contentEditable = "false";
  element.setAttribute("role", "status");
  element.setAttribute("aria-live", "polite");

  const label = document.createElement("span");
  label.className = "min-w-0 truncate";
  label.textContent = `${LABEL(t)[type]} ${fileName}`;

  const track = document.createElement("span");
  track.className = "relative h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-blue-100";
  const bar = document.createElement("span");
  bar.className = "absolute inset-0 origin-left rounded-full bg-blue-500 transition-transform duration-150";
  bar.style.transform = "scaleX(0)";
  track.append(bar);

  const percent = document.createElement("span");
  percent.className = "w-9 shrink-0 text-right tabular-nums font-semibold";
  percent.textContent = "0%";

  element.append(label, track, percent);
  return {
    element,
    setProgress(fraction) {
      const clamped = Math.max(0, Math.min(1, fraction));
      bar.style.transform = `scaleX(${clamped})`;
      percent.textContent = `${Math.round(clamped * 100)}%`;
    },
  };
}
