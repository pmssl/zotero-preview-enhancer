export const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));
export const limitZoom = (zoom: number) => clamp(zoom, 0.1, 4);

export function constrainSize(
  requested: number,
  available: number,
  minimum: number,
) {
  return clamp(requested, Math.min(minimum, available), available);
}

export function zoomScroll(
  scroll: number,
  anchor: number,
  before: number,
  after: number,
) {
  return ((scroll + anchor) * after) / before - anchor;
}

export function normalizedCenter(
  scroll: number,
  viewport: number,
  image: number,
) {
  if (image <= viewport) return 0.5;
  return clamp((scroll + viewport / 2) / image, 0, 1);
}

export function scrollForCenter(
  center: number,
  viewport: number,
  image: number,
) {
  return center * image - viewport / 2;
}

export function classifyLink(text: string) {
  const label = text.trim().normalize("NFKC");
  if (/^(?:fig(?:ure)?s?\.?\s*\d|图\s*\d)/iu.test(label)) return "figure";
  if (/^(?:tab(?:le)?s?\.?\s*\d|表\s*\d)/iu.test(label)) return "table";
  if (/^(?:eq(?:uation)?s?\.?\s*\(?\d|公式\s*\(?\d)/iu.test(label))
    return "equation";
  return "unknown";
}

export type Rect = readonly [number, number, number, number];
export interface Position {
  pageIndex: number;
  rects: Rect[];
}

export function destinationKey(
  documentId: string,
  destination: Position | undefined,
) {
  if (
    !documentId ||
    !destination ||
    !Number.isSafeInteger(destination.pageIndex) ||
    destination.pageIndex < 0 ||
    !Array.isArray(destination.rects) ||
    !destination.rects.length ||
    !destination.rects.every(
      (rect) =>
        Array.isArray(rect) && rect.length === 4 && rect.every(Number.isFinite),
    )
  )
    return undefined;
  return JSON.stringify([documentId, destination.pageIndex, destination.rects]);
}

export interface PreviewState {
  centerX: number;
  centerY: number;
  zoom: number;
  width: number;
  height: number;
}

export function readHistory(json: string): Map<string, PreviewState> {
  try {
    const { version, entries } = JSON.parse(json);
    if (version !== 1 || !Array.isArray(entries)) return new Map();
    return new Map(
      entries
        .filter((entry): entry is [string, PreviewState] => {
          if (!Array.isArray(entry) || typeof entry[0] !== "string")
            return false;
          const state = entry[1];
          return (
            state &&
            [
              state.centerX,
              state.centerY,
              state.zoom,
              state.width,
              state.height,
            ].every(Number.isFinite) &&
            state.centerX >= 0 &&
            state.centerX <= 1 &&
            state.centerY >= 0 &&
            state.centerY <= 1 &&
            state.zoom === limitZoom(state.zoom) &&
            state.width > 0 &&
            state.height > 0
          );
        })
        .slice(-300),
    );
  } catch {
    return new Map();
  }
}

export function updateHistory(
  json: string,
  key: string,
  state?: PreviewState,
  capacity = 300,
) {
  const entries = readHistory(json);
  entries.delete(key);
  if (state) entries.set(key, state);
  return JSON.stringify({
    version: 1,
    entries: capacity > 0 ? [...entries].slice(-capacity) : [],
  });
}
