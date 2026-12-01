import {
  classifyLink,
  destinationKey,
  type Position,
  type Rect,
} from "./model";
import { getPref } from "../../utils/prefs";

type Character = {
  c: string;
  rect: Rect;
  spaceAfter?: boolean;
  lineBreakAfter?: boolean;
};
type PDFView = {
  _pdfPages?: Record<number, { chars?: Character[] }>;
  _iframeWindow?: {
    PDFViewerApplication?: { pdfDocument?: { fingerprints?: string[] } };
  };
};
type Overlay = {
  type: string;
  image: string;
  rect: Rect;
  x: number;
  y: number;
  position: Position;
  destinationPosition: Position;
};
type Side = "primary" | "secondary";
type InternalReader = {
  _state?: Partial<Record<`${Side}ViewOverlayPopup`, Overlay>>;
  _primaryView?: PDFView;
  _secondaryView?: PDFView;
};
export interface ReaderSource {
  _internalReader?: unknown;
  itemID?: number;
}

export function previewMetadata(
  reader: ReaderSource | undefined,
  pane: HTMLElement,
  image: HTMLImageElement,
) {
  const side = pane.classList.contains("secondary-view")
    ? "secondary"
    : "primary";
  const internal = reader?._internalReader as InternalReader | undefined;
  const overlay = internal?._state?.[`${side}ViewOverlayPopup`];
  if (
    overlay?.type !== "internal-link" ||
    overlay.image !== image.getAttribute("src") ||
    !Number.isFinite(overlay.x) ||
    !Number.isFinite(overlay.y)
  )
    return undefined;

  const view =
    side === "primary" ? internal?._primaryView : internal?._secondaryView;
  const fingerprint =
    view?._iframeWindow?.PDFViewerApplication?.pdfDocument?.fingerprints?.[0];
  const item = reader?.itemID ? Zotero.Items.get(reader.itemID) : undefined;
  const key =
    fingerprint && item && item.key
      ? destinationKey(
          JSON.stringify([item.libraryID, item.key, fingerprint]),
          overlay.destinationPosition,
        )
      : undefined;

  const chars =
    getPref("smartPosition") && overlay.position
      ? view?._pdfPages?.[overlay.position.pageIndex]?.chars
      : undefined;
  let text = "";
  if (chars && overlay.position.rects?.length) {
    for (const char of chars) {
      if (!char.rect || typeof char.c !== "string") continue;
      const [left, bottom, right, top] = char.rect;
      const x = (left + right) / 2;
      const y = (bottom + top) / 2;
      if (
        overlay.position.rects.some(
          ([l, b, r, t]) => x >= l && x <= r && y >= b && y <= t,
        )
      ) {
        text += char.c + (char.spaceAfter || char.lineBreakAfter ? " " : "");
      }
    }
  }
  const type = classifyLink(text);
  const ratio =
    type === "figure"
      ? getPref("figureAnchor") / 100
      : type === "table"
        ? getPref("tableAnchor") / 100
        : 0.5;
  return {
    x: overlay.x,
    y: overlay.y,
    rect: overlay.rect,
    ratio,
    key,
    overlay,
  };
}
