# Zotero Preview Enhancer

[简体中文](README.md) · [Development and verification](DEVELOPMENT.md) · [Changelog](CHANGELOG.md)

Pan, zoom, resize, and pin the previews Zotero shows when you hover over internal PDF links. A pinned preview stays in its split pane while you continue reading.

## Upstream and additions

This repository forks [Zotero Cite Preview Resizer](https://github.com/jagaldol/zotero-cite-preview-resizer) by jagaldol. It extends the original popup resizing with:

- Preview panning, pointer-centered zoom, and fit-to-page and fit-to-width modes.
- Movable pinned previews with a toolbar grip and arrow-key controls.
- Figure and table positioning heuristics and saved views per link destination.
- A Simplified Chinese interface and additional preview settings.

## Install

1. Run `npm ci` and `npm run build`, or use the built `zotero-preview-enhancer-0.1.1.xpi`.
2. In Zotero, open **Tools → Plugins**, click the gear, and choose **Install Plugin From File**.
3. Select the XPI. Open a PDF and hover over a linked figure, table, or other internal reference.
4. Open **Settings → Preview Enhancer** to adjust defaults, positioning, or history.

## Use

| Control                                         | Action                                                                   |
| ----------------------------------------------- | ------------------------------------------------------------------------ |
| Drag with the primary mouse button              | Pan the page preview                                                     |
| Wheel or Shift + wheel                          | Scroll within the preview                                                |
| Ctrl + wheel, or ⌘ + wheel on macOS             | Zoom around the pointer                                                  |
| −, +, 1∶1                                       | Zoom out, zoom in, or restore the native display scale                   |
| ▣, ↔                                            | Fit the page preview or fit its width                                    |
| Bottom-right handle                             | Resize. Use arrow keys when the handle has focus                         |
| Pin, ×, Escape                                  | Toggle pinning. Close with × or Escape                                   |
| Drag ⠿ at the left of the toolbar after pinning | Move the window within its pane. Use arrow keys when the grip has focus  |
| ↺, ⌫                                            | Reset the current view, or clear this destination’s saved view and reset |

The popup defaults to 800 × 600 CSS pixels and stays within its reader pane. Manual adjustments automatically save a normalized center, zoom, and popup size for the destination. Resizing also updates the default dimensions unless **Keep configured popup size fixed** is enabled. Settings are available in English, Simplified Chinese, and Korean.

## Compatibility and limits

- Install and update this build from its XPI file.
- The manifest allows Zotero 7.0–10.x. The headless integration suite ran on Zotero 10.0.8 on Windows. Desktop interaction on earlier releases, macOS, and Linux awaits verification.
- Zotero supplies the destination PNG and may trim blank outer margins. Fit uses the available page preview. Image detail at high zoom depends on the original PNG.
- Smart positioning uses text extracted inside the link rectangle. Figure references show more above the destination and table references show more below. Equations and unrecognized links use centered positioning. Reliable link text depends on the PDF text layer.
- The local Zotero profile stores up to 300 destinations. Links with identical target coordinates share a record. History requires a PDF fingerprint, attachment identity, and a resolved destination.
- The upstream resize, size preference, and hide-preview controls remain available for the popup types they originally styled. Enhanced interactions apply to internal PDF links with a native page preview.

## Build

Use Node.js 24 and npm.

```sh
npm ci
npm run test:unit
npm run lint:check
npm run build
```

The build writes `.scaffold/build/zotero-preview-enhancer-0.1.1.xpi`. Use `npm test` for Zotero integration tests. See the [development notes](DEVELOPMENT.md) for headless commands and what was tested.

Based on [Zotero Cite Preview Resizer](https://github.com/jagaldol/zotero-cite-preview-resizer) by jagaldol. Licensed under the [GNU AGPL v3 or later](LICENSE).
