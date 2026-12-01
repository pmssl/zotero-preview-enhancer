import { getString } from "../../utils/locale";
import { getPref, setPref } from "../../utils/prefs";
import {
  clamp,
  constrainSize,
  limitZoom,
  normalizedCenter,
  readHistory,
  scrollForCenter,
  updateHistory,
  zoomScroll,
  type PreviewState,
} from "./model";
import type { previewMetadata } from "./readerMetadata";

type Metadata = ReturnType<typeof previewMetadata>;
type Fit = "page" | "width";
type PointerAction = "pan" | "resize" | "move";
const arrowSteps: Record<string, [number, number]> = {
  ArrowLeft: [-16, 0],
  ArrowRight: [16, 0],
  ArrowUp: [0, -16],
  ArrowDown: [0, 16],
};
type Gesture = {
  id: number;
  target: HTMLElement;
  x: number;
  y: number;
  originX: number;
  originY: number;
  left: number;
  top: number;
  width: number;
  height: number;
};

export class PreviewController {
  readonly panel: HTMLElement;
  readonly viewport: HTMLDivElement;
  readonly image: HTMLImageElement;
  readonly resizeObserver: ResizeObserver;
  readonly abort: AbortController;
  pinned = false;
  hovered = false;
  gesture?: Gesture;
  private zoom = 1;
  private fit?: Fit;
  private width = getPref("popupWidth");
  private height = getPref("popupHeight");
  private readonly baseWidth: number;
  private readonly baseHeight: number;
  private readonly percent: HTMLOutputElement;
  private readonly pin: HTMLButtonElement;
  private readonly toolbar: HTMLDivElement;
  private readonly moveHandle: HTMLButtonElement;
  private windowPosition?: { left: number; top: number };
  private readonly clear: HTMLButtonElement;
  private readonly fallback: {
    left: number;
    top: number;
    x: number;
    y: number;
  };

  constructor(
    private pane: HTMLElement,
    native: HTMLElement,
    source: HTMLImageElement,
    private metadata: Metadata,
    private onClose: () => void,
    private onRelease: () => void,
  ) {
    const doc = native.ownerDocument!;
    const win = doc.defaultView!;
    this.abort = new (win as Window & typeof globalThis).AbortController();
    const { signal } = this.abort;
    const nativeViewport = source.parentElement!;
    const nativeRect = native.getBoundingClientRect();
    const bounds = pane.getBoundingClientRect();
    this.fallback = {
      left: nativeRect.left - bounds.left,
      top: nativeRect.top - bounds.top,
      x: nativeViewport.scrollLeft + nativeViewport.clientWidth / 2,
      y: nativeViewport.scrollTop + nativeViewport.clientHeight / 2,
    };
    this.baseWidth = Number(source.getAttribute("width"));
    this.baseHeight = Number(source.getAttribute("height"));
    this.panel = doc.createElement("section");
    this.panel.className = "zpe-panel";
    this.panel.setAttribute("aria-label", getString("preview-title"));
    this.viewport = doc.createElement("div");
    this.viewport.className = "zpe-viewport";
    this.viewport.dir = "ltr";
    this.viewport.tabIndex = 0;
    this.viewport.setAttribute("aria-label", getString("preview-title"));
    this.image = doc.createElement("img");
    this.image.src = source.src;
    this.image.alt = getString("preview-image");
    this.image.draggable = false;
    this.viewport.append(this.image);
    this.toolbar = doc.createElement("div");
    this.toolbar.className = "zpe-toolbar";
    this.toolbar.setAttribute("role", "group");
    this.toolbar.setAttribute("aria-label", getString("preview-title"));

    const button = (
      symbol: string,
      label: Parameters<typeof getString>[0],
      action?: () => void,
    ) => {
      const element = doc.createElement("button");
      element.type = "button";
      element.textContent = symbol;
      element.title = getString(label);
      element.setAttribute("aria-label", element.title);
      if (action) element.addEventListener("click", action, { signal });
      return element;
    };
    const zoomButton = (factor: number) => {
      this.zoomTo(this.zoom * factor);
      this.save();
    };
    this.percent = doc.createElement("output");
    this.percent.setAttribute("aria-label", getString("preview-zoom"));
    this.pin = button("", "preview-pin", () => this.setPinned(!this.pinned));
    const svgNS = "http://www.w3.org/2000/svg";
    const pinIcon = doc.createElementNS(svgNS, "svg");
    pinIcon.setAttribute("width", "14");
    pinIcon.setAttribute("height", "14");
    pinIcon.setAttribute("viewBox", "0 0 16 16");
    pinIcon.setAttribute("aria-hidden", "true");
    const pinPath = doc.createElementNS(svgNS, "path");
    pinPath.setAttribute("d", "M5 2h6M6 2v5l-2 3h8l-2-3V2M8 10v4");
    pinPath.setAttribute("fill", "none");
    pinPath.setAttribute("stroke", "currentColor");
    pinPath.setAttribute("stroke-linecap", "round");
    pinPath.setAttribute("stroke-linejoin", "round");
    pinIcon.append(pinPath);
    this.pin.append(pinIcon);
    this.clear = button("⌫", "preview-clear", () => this.reset(true));
    this.moveHandle = button("⠿", "preview-move");
    this.moveHandle.className = "zpe-move";
    this.moveHandle.addEventListener(
      "keydown",
      (event: KeyboardEvent) => {
        const delta = arrowSteps[event.key];
        if (!delta || !this.pinned) return;
        event.preventDefault();
        this.moveTo(
          this.panel.offsetLeft + delta[0],
          this.panel.offsetTop + delta[1],
        );
      },
      { signal },
    );
    this.toolbar.append(
      this.moveHandle,
      button("−", "preview-out", () => zoomButton(1 / 1.2)),
      this.percent,
      button("+", "preview-in", () => zoomButton(1.2)),
      button("▣", "preview-fit", () => this.fitTo("page")),
      button("↔", "preview-width", () => this.fitTo("width")),
      button("1∶1", "preview-actual", () => {
        this.zoomTo(1);
        this.save();
      }),
      button("↺", "preview-reset", () => this.reset()),
      this.clear,
      this.pin,
      button("×", "preview-close", onClose),
    );
    const handle = button("◢", "preview-resize");
    handle.className = "zpe-resize";
    handle.addEventListener(
      "keydown",
      (event: KeyboardEvent) => {
        const delta = arrowSteps[event.key];
        if (!delta) return;
        event.preventDefault();
        const { offsetWidth: width, offsetHeight: height } = this.panel;
        this.resize(width + delta[0], height + delta[1]);
        this.saveSize(width, height);
      },
      { signal },
    );

    this.panel.append(this.toolbar, this.viewport, handle);
    pane.append(this.panel);
    this.panel.addEventListener(
      "pointerenter",
      () => {
        this.hovered = true;
      },
      { signal },
    );
    this.panel.addEventListener(
      "pointerleave",
      () => {
        this.hovered = false;
        onRelease();
      },
      { signal },
    );
    for (const type of [
      "mousedown",
      "mouseup",
      "click",
      "dblclick",
      "contextmenu",
      "pointerdown",
      "pointerup",
    ]) {
      this.panel.addEventListener(
        type,
        (event: Event) => event.stopPropagation(),
        { signal },
      );
    }
    this.panel.addEventListener("wheel", this.wheel, {
      passive: false,
      signal,
    });
    this.panel.addEventListener(
      "keydown",
      (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        } else if (
          event.target === this.viewport &&
          !event.ctrlKey &&
          !event.metaKey
        ) {
          const step = this.viewport.clientHeight * 0.85;
          const keys: Record<string, [number, number]> = {
            ArrowLeft: [-40, 0],
            ArrowRight: [40, 0],
            ArrowUp: [0, -40],
            ArrowDown: [0, 40],
            PageUp: [0, -step],
            PageDown: [0, step],
          };
          const delta = keys[event.key];
          if (delta) {
            event.preventDefault();
            this.viewport.scrollBy(delta[0], delta[1]);
            this.save();
          }
        }
        event.stopPropagation();
      },
      { signal },
    );
    this.bindPointer(this.viewport, "pan");
    this.bindPointer(handle, "resize");
    this.bindPointer(this.moveHandle, "move");

    this.refreshControls();
    const saved =
      metadata?.key && getPref("rememberPreview")
        ? readHistory(getPref("previewHistory")).get(metadata.key)
        : undefined;
    if (saved) {
      this.width = saved.width;
      this.height = saved.height;
      this.applySize();
      this.setZoom(saved.zoom);
      this.restoreCenter(saved);
    } else {
      this.reset();
    }
    this.setPinned(getPref("defaultPinned"));
    this.resizeObserver = new win.ResizeObserver(() => {
      if (!pane.clientWidth || !pane.clientHeight) return;
      this.resize(this.width, this.height);
    });
    this.resizeObserver.observe(pane);
  }

  refreshControls() {
    this.toolbar.hidden = !getPref("showToolbar");
    this.clear.disabled = !this.metadata?.key;
    this.viewport.classList.toggle("zpe-pannable", getPref("enablePan"));
  }

  setPinned(pinned: boolean) {
    const changed = pinned !== this.pinned;
    this.pinned = pinned;
    this.moveHandle.hidden = !pinned;
    if (!pinned) this.windowPosition = undefined;
    this.pin.title = getString(pinned ? "preview-unpin" : "preview-pin");
    this.pin.setAttribute("aria-label", this.pin.title);
    this.pin.setAttribute("aria-pressed", String(pinned));
    if (changed) this.resize(this.width, this.height);
    if (!pinned) this.onRelease();
  }

  private center() {
    const v = this.viewport;
    return {
      centerX: normalizedCenter(
        v.scrollLeft,
        v.clientWidth,
        this.baseWidth * this.zoom,
      ),
      centerY: normalizedCenter(
        v.scrollTop,
        v.clientHeight,
        this.baseHeight * this.zoom,
      ),
    };
  }

  private restoreCenter({
    centerX,
    centerY,
  }: Pick<PreviewState, "centerX" | "centerY">) {
    const v = this.viewport;
    v.scrollLeft = scrollForCenter(
      centerX,
      v.clientWidth,
      this.baseWidth * this.zoom,
    );
    v.scrollTop = scrollForCenter(
      centerY,
      v.clientHeight,
      this.baseHeight * this.zoom,
    );
  }

  private setZoom(zoom: number) {
    this.zoom = limitZoom(zoom);
    this.image.style.width = `${this.baseWidth * this.zoom}px`;
    this.image.style.height = `${this.baseHeight * this.zoom}px`;
    this.percent.value = `${Math.round(this.zoom * 100)}%`;
  }

  private zoomTo(
    zoom: number,
    x = this.viewport.clientWidth / 2,
    y = this.viewport.clientHeight / 2,
  ) {
    this.fit = undefined;
    const { scrollLeft, scrollTop } = this.viewport;
    const previous = this.zoom;
    this.setZoom(zoom);
    this.viewport.scrollLeft = zoomScroll(scrollLeft, x, previous, this.zoom);
    this.viewport.scrollTop = zoomScroll(scrollTop, y, previous, this.zoom);
  }

  private applyFit(fit: Fit) {
    const v = this.viewport;
    let width = v.offsetWidth;
    const height = v.offsetHeight;
    if (
      fit === "width" &&
      (width / this.baseWidth) * this.baseHeight > height
    ) {
      v.style.overflowY = "scroll";
      width = v.clientWidth;
      v.style.removeProperty("overflow-y");
    }
    this.setZoom(
      fit === "page"
        ? Math.min(width / this.baseWidth, height / this.baseHeight)
        : width / this.baseWidth,
    );
  }

  private fitTo(fit: Fit) {
    const center = this.center();
    this.fit = fit;
    this.applyFit(fit);
    this.restoreCenter(center);
    this.save();
  }

  private reset(clear = false) {
    if (clear && this.metadata?.key) {
      setPref(
        "previewHistory",
        updateHistory(getPref("previewHistory"), this.metadata.key),
      );
    }
    this.fit = undefined;
    this.width = getPref("popupWidth");
    this.height = getPref("popupHeight");
    this.applySize();
    this.setZoom((getPref("defaultZoom") || 100) / 100);
    const v = this.viewport;
    v.scrollLeft =
      (this.metadata?.x ?? this.fallback.x) * this.zoom - v.clientWidth / 2;
    v.scrollTop =
      (this.metadata?.y ?? this.fallback.y) * this.zoom -
      v.clientHeight * (this.metadata?.ratio ?? 0.5);
  }

  private applySize() {
    const availableWidth = Math.max(1, this.pane.clientWidth - 8);
    // Leave a part of the document reachable when the pinned panel fills the pane.
    const space = this.pinned ? Math.min(64, this.pane.clientHeight * 0.18) : 8;
    const availableHeight = Math.max(1, this.pane.clientHeight - space);
    const width = constrainSize(this.width, availableWidth, 240);
    const height = constrainSize(this.height, availableHeight, 180);
    const rect = this.metadata?.rect;
    let { left, top } = this.fallback;
    if (this.gesture?.target.classList.contains("zpe-resize")) {
      left = this.gesture.originX;
      top = this.gesture.originY;
    } else if (this.windowPosition) {
      ({ left, top } = this.windowPosition);
    } else if (rect?.length === 4 && rect.every(Number.isFinite)) {
      const [l, t, r, b] = rect;
      left = (l + r - width) / 2;
      top = b + 1;
      if (top + height > availableHeight && t - height >= 4) {
        top = t - height - 1;
      } else if (top + height > availableHeight) {
        top = (t + b - height) / 2;
        left = r + width <= availableWidth ? r + 1 : l - width - 1;
        if (left < 4 && r + width > availableWidth) {
          // Avoid covering the trigger where possible, even in a narrow split.
          top = t > availableHeight - b ? t - height - 1 : b + 1;
          left = (l + r - width) / 2;
        }
      }
    }
    Object.assign(this.panel.style, {
      width: `${width}px`,
      height: `${height}px`,
    });
    this.positionWindow(left, top);
  }

  private positionWindow(left: number, top: number) {
    const place = (value: number, paneSize: number, panelSize: number) => {
      const margin = Math.min(4, Math.max(0, (paneSize - panelSize) / 2));
      return clamp(
        value,
        margin,
        Math.max(margin, paneSize - panelSize - margin),
      );
    };
    const position = {
      left: place(left, this.pane.clientWidth, this.panel.offsetWidth),
      top: place(top, this.pane.clientHeight, this.panel.offsetHeight),
    };
    this.panel.style.left = `${position.left}px`;
    this.panel.style.top = `${position.top}px`;
    return position;
  }

  private moveTo(left: number, top: number) {
    this.windowPosition = this.positionWindow(left, top);
  }

  private resize(width: number, height: number) {
    const center = this.center();
    this.width = width;
    this.height = height;
    this.applySize();
    if (this.fit) this.applyFit(this.fit);
    this.restoreCenter(center);
  }

  private save() {
    const key = this.metadata?.key;
    if (!key || !getPref("rememberPreview")) return;
    setPref(
      "previewHistory",
      updateHistory(getPref("previewHistory"), key, {
        ...this.center(),
        zoom: this.zoom,
        width: this.width,
        height: this.height,
      }),
    );
  }

  private saveSize(originalWidth: number, originalHeight: number) {
    if (
      this.panel.offsetWidth === originalWidth &&
      this.panel.offsetHeight === originalHeight
    )
      return;
    this.width = Math.max(240, this.panel.offsetWidth);
    this.height = Math.max(180, this.panel.offsetHeight);
    if (!getPref("lockPopupSize")) {
      setPref("popupWidth", this.width);
      setPref("popupHeight", this.height);
    }
    this.save();
  }

  private wheel = (event: WheelEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const v = this.viewport;
    const scale =
      event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? v.clientHeight : 1;
    if (event.ctrlKey || event.metaKey) {
      if (!getPref("wheelZoom")) return;
      const rect = v.getBoundingClientRect();
      this.zoomTo(
        this.zoom * Math.exp(clamp(-event.deltaY * scale * 0.002, -1, 1)),
        clamp(event.clientX - rect.left, 0, v.clientWidth),
        clamp(event.clientY - rect.top, 0, v.clientHeight),
      );
    } else {
      v.scrollLeft +=
        (event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX) * scale;
      if (!event.shiftKey || event.deltaX) v.scrollTop += event.deltaY * scale;
    }
    this.save();
  };

  private bindPointer(target: HTMLElement, action: PointerAction) {
    const { signal } = this.abort;
    const v = this.viewport;
    target.addEventListener(
      "pointerdown",
      (event: PointerEvent) => {
        if (
          event.button !== 0 ||
          this.gesture ||
          (action === "pan" && !getPref("enablePan")) ||
          (action === "move" && !this.pinned)
        )
          return;
        if (action === "pan") {
          const rect = v.getBoundingClientRect();
          if (
            event.clientX >= rect.left + v.clientWidth ||
            event.clientY >= rect.top + v.clientHeight
          )
            return;
          v.focus({ preventScroll: true });
        } else if (action === "move") {
          target.focus({ preventScroll: true });
        }
        event.preventDefault();
        target.setPointerCapture(event.pointerId);
        this.gesture = {
          target,
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          originX: this.panel.offsetLeft,
          originY: this.panel.offsetTop,
          left: v.scrollLeft,
          top: v.scrollTop,
          width: this.panel.offsetWidth,
          height: this.panel.offsetHeight,
        };
        if (action !== "resize") target.classList.add("zpe-grabbing");
      },
      { signal },
    );
    target.addEventListener(
      "pointermove",
      (event: PointerEvent) => {
        const drag = this.gesture;
        if (drag?.id !== event.pointerId || drag.target !== target) return;
        event.stopPropagation();
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (action === "resize") this.resize(drag.width + dx, drag.height + dy);
        else if (action === "move")
          this.moveTo(drag.originX + dx, drag.originY + dy);
        else {
          v.scrollLeft = drag.left - dx;
          v.scrollTop = drag.top - dy;
        }
      },
      { signal },
    );
    const end = (event: PointerEvent) => {
      const gesture = this.gesture;
      if (gesture?.id !== event.pointerId || gesture.target !== target) return;
      this.gesture = undefined;
      if (target.hasPointerCapture(event.pointerId))
        target.releasePointerCapture(event.pointerId);
      target.classList.remove("zpe-grabbing");
      if (action === "resize") this.saveSize(gesture.width, gesture.height);
      else if (action === "pan") this.save();
      this.onRelease();
    };
    for (const event of [
      "pointerup",
      "pointercancel",
      "lostpointercapture",
    ] as const) {
      target.addEventListener(event, end, { signal });
    }
  }

  dispose() {
    this.abort.abort();
    if (this.gesture?.target.hasPointerCapture(this.gesture.id)) {
      this.gesture.target.releasePointerCapture(this.gesture.id);
    }
    this.resizeObserver.disconnect();
    this.panel.remove();
  }
}
