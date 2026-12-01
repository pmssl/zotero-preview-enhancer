import { getPref } from "../../utils/prefs";
import { PreviewController } from "./controller";
import { previewMetadata, type ReaderSource } from "./readerMetadata";

const selector = ".view-popup.preview-popup";
const hidden = "data-zpe-source";
const css = `
[${hidden}] { visibility: hidden !important; pointer-events: none !important; }
.zpe-panel {
  position: absolute; box-sizing: border-box; z-index: 2; direction: ltr;
  display: flex; flex-direction: column; overflow: hidden; user-select: none;
  border: 1px solid var(--fill-quinary, GrayText); border-radius: 8px;
  color: var(--fill-primary, CanvasText); background: var(--material-background, Canvas);
  box-shadow: 0 4px 18px #0005;
}
.zpe-toolbar {
  display: flex; flex: none; align-items: center; gap: 3px; padding: 3px;
  overflow-x: auto; border-bottom: 1px solid var(--fill-quinary, GrayText);
}
.zpe-toolbar[hidden] { display: none; }
.zpe-toolbar button, .zpe-resize {
  font: inherit; color: inherit; background: transparent; border: 0;
  border-radius: 4px; min-width: 23px; min-height: 23px; padding: 2px;
}
.zpe-toolbar button:hover, .zpe-toolbar button[aria-pressed="true"], .zpe-resize:hover {
  background: var(--fill-quinary, color-mix(in srgb, CanvasText 15%, Canvas));
}
.zpe-toolbar button:focus-visible, .zpe-resize:focus-visible, .zpe-viewport:focus-visible {
  outline: 2px solid Highlight; outline-offset: -2px;
}
.zpe-toolbar output { min-width: 4ch; text-align: center; }
.zpe-toolbar .zpe-move { flex: none; cursor: move; touch-action: none; }
.zpe-toolbar .zpe-move.zpe-grabbing { cursor: grabbing; }
.zpe-viewport { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; }
.zpe-viewport img { display: block; max-width: none; max-height: none; pointer-events: none; }
.zpe-pannable { cursor: grab; touch-action: none; }
.zpe-grabbing { cursor: grabbing; }
.zpe-panel .zpe-resize {
  position: absolute; bottom: 0; right: 0; min-width: 16px; min-height: 16px;
  padding: 0; background: Canvas; cursor: nwse-resize; touch-action: none;
}
`;

type Active = {
  controller: PreviewController;
  native: HTMLElement;
  image: string | null;
  overlay:
    NonNullable<ReturnType<typeof previewMetadata>>["overlay"] | undefined;
  frame: Element | null;
};

export function watchPreviews(doc: Document, reader: ReaderSource | undefined) {
  const win = doc.defaultView! as Window & typeof globalThis;
  const style = doc.createElement("style");
  style.textContent = css;
  doc.documentElement!.append(style);
  const active = new Map<HTMLElement, Active>();
  const closed = new WeakMap<
    HTMLElement,
    { image: string | null; overlay: Active["overlay"] }
  >();
  const frames = new Map<HTMLIFrameElement, AbortController>();
  const abort = new win.AbortController();
  const { signal } = abort;
  let disposed = false;
  const stop = (pane: HTMLElement) => {
    active.get(pane)?.controller.dispose();
    active.delete(pane);
  };
  const frameFor = (pane: HTMLElement) => {
    const side = pane.classList.contains("secondary-view")
      ? "secondary"
      : "primary";
    return doc.querySelector(
      `#${side}-view > iframe`,
    ) as HTMLIFrameElement | null;
  };

  function escape(event: KeyboardEvent, handle?: HTMLElement) {
    if (event.key !== "Escape") return;
    const pane =
      handle ??
      ((event.target as Element | null)?.closest?.(
        ".primary-view,.secondary-view",
      ) as HTMLElement | undefined);
    const target =
      (pane && active.get(pane)?.controller.pinned ? pane : undefined) ??
      [...active.keys()]
        .reverse()
        .find((key) => active.get(key)?.controller.pinned);
    if (!target) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    dismiss(target);
  }

  function dismiss(pane: HTMLElement) {
    const current = active.get(pane);
    const native = pane.querySelector(selector) as HTMLElement | null;
    if (current && native) {
      const img = native.querySelector(
        ".inner > img",
      ) as HTMLImageElement | null;
      closed.set(native, {
        image: img?.getAttribute("src") ?? null,
        overlay: img ? metadataFor(pane, img)?.overlay : undefined,
      });
    }
    stop(pane);
  }

  function metadataFor(pane: HTMLElement, image: HTMLImageElement) {
    try {
      return previewMetadata(reader, pane, image);
    } catch (error) {
      Zotero.debug(`Preview Enhancer: ${error}`);
      return undefined;
    }
  }

  function sync() {
    if (disposed) return;
    if (!getPref("enhancePreview") || getPref("disablePreview")) {
      for (const pane of active.keys()) stop(pane);
      for (const element of doc.querySelectorAll(`[${hidden}]`))
        element.removeAttribute(hidden);
      return;
    }

    const panes = Array.from(
      doc.querySelectorAll(
        "#split-view .primary-view:not([id]), #split-view .secondary-view:not([id]), .split-view .primary-view:not([id]), .split-view .secondary-view:not([id])",
      ),
    ) as HTMLElement[];
    const liveFrames = new Set<HTMLIFrameElement>();
    for (const pane of panes) {
      const frame = frameFor(pane);
      if (frame) {
        liveFrames.add(frame);
        if (!frames.has(frame)) {
          const binding = new win.AbortController();
          let off: (() => void) | undefined;
          const bind = () => {
            off?.();
            const child = frame.contentWindow;
            if (!child) return;
            const key = (event: KeyboardEvent) => escape(event, pane);
            child.addEventListener("keydown", key, true);
            off = () => child.removeEventListener("keydown", key, true);
          };
          frame.addEventListener("load", bind, { signal: binding.signal });
          binding.signal.addEventListener("abort", () => off?.(), {
            once: true,
          });
          bind();
          frames.set(frame, binding);
        }
      }
      const native = pane.querySelector(selector) as HTMLElement | null;
      const img = native?.querySelector(
        ".inner > img",
      ) as HTMLImageElement | null;
      const image = img?.getAttribute("src") ?? null;
      const supported = Boolean(
        image?.startsWith("data:image/png") &&
        Number(img?.getAttribute("width")) > 0 &&
        Number(img?.getAttribute("height")) > 0,
      );
      let current = active.get(pane);
      if (current && current.frame !== frame) {
        stop(pane);
        current = undefined;
      }
      if (
        current?.controller.pinned ||
        current?.controller.gesture ||
        current?.controller.hovered
      ) {
        if (native && supported) native.setAttribute(hidden, "");
        continue;
      }
      if (!native || !img || !supported) {
        stop(pane);
        native?.removeAttribute(hidden);
        continue;
      }
      if (!pane.clientWidth || !pane.clientHeight) continue;
      const metadata = metadataFor(pane, img);
      const overlay = metadata?.overlay;
      const previous = closed.get(native);
      if (previous && previous.image === image && previous.overlay === overlay)
        continue;
      if (
        current &&
        current.native === native &&
        current.image === image &&
        current.overlay === overlay
      )
        continue;
      stop(pane);
      const controller = new PreviewController(
        pane,
        native,
        img,
        metadata,
        () => dismiss(pane),
        () => win.queueMicrotask(sync),
      );
      active.set(pane, { controller, native, image, overlay, frame });
      native.setAttribute(hidden, "");
    }
    for (const pane of active.keys())
      if (!pane.isConnected || !panes.includes(pane)) stop(pane);
    for (const [frame, binding] of frames) {
      if (liveFrames.has(frame)) continue;
      binding.abort();
      frames.delete(frame);
    }
  }

  doc.addEventListener(
    "keydown",
    (event: KeyboardEvent) => {
      if (!(event.target as Element | null)?.closest?.(".zpe-panel"))
        escape(event);
    },
    { capture: true, signal },
  );

  const observer = new win.MutationObserver((records: MutationRecord[]) => {
    if (
      records.some((record) => {
        const target = record.target as Element;
        if (record.type === "attributes") {
          return record.attributeName === "style"
            ? target.matches(selector)
            : Boolean(target.closest(selector));
        }
        if (target.closest?.(selector)) return true;
        return [...record.addedNodes, ...record.removedNodes].some((node) => {
          if (node?.nodeType !== 1) return false;
          const element = node as Element;
          const watched = `${selector}, .primary-view, .secondary-view, iframe`;
          return (
            element.matches(watched) || Boolean(element.querySelector(watched))
          );
        });
      })
    )
      sync();
  });
  observer.observe(doc.documentElement!, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["src", "style"],
  });
  sync();
  return {
    refresh() {
      for (const { controller } of active.values())
        controller.refreshControls();
      sync();
    },
    dispose() {
      disposed = true;
      abort.abort();
      observer.disconnect();
      for (const binding of frames.values()) binding.abort();
      frames.clear();
      for (const pane of active.keys()) stop(pane);
      for (const element of doc.querySelectorAll(`[${hidden}]`))
        element.removeAttribute(hidden);
      style.remove();
    },
  };
}
