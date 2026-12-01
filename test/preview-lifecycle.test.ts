import { assert } from "chai";
import { config } from "../package.json";

function fixturePDF() {
  const stream =
    "0.1 0.4 0.8 rg 60 420 470 280 re f\nBT /F1 18 Tf 60 380 Td (Figure 1) Tj ET\nBT /F1 18 Tf 60 55 Td (Footer) Tj ET\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R /Annots [6 0 R] >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Annot /Subtype /Link /Rect [59 375 132 399] /Dest [3 0 R /XYZ 60 380 null] >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  return (
    pdf +
    [
      "xref",
      "0 7",
      "0000000000 65535 f ",
      ...offsets.map(
        (offset) => `${String(offset).padStart(10, "0")} 00000 n `,
      ),
      "trailer",
      "<< /Size 7 /Root 1 0 R >>",
      "startxref",
      pdf.length,
      "%%EOF",
      "",
    ].join("\n")
  );
}

async function until<T>(read: () => T | null | undefined, label: string) {
  for (let i = 0; i < 200; i++) {
    const result = read();
    if (result) return result;
    await Zotero.Promise.delay(10);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

type NativePosition = { pageIndex: number; rects: number[][] };
type NativePreview = {
  image: string;
  width: number;
  height: number;
  x: number;
  y: number;
};
type NativeView = {
  initializedPromise: Promise<void>;
  _pdfPages: Record<number, { chars?: unknown[] }>;
  _pdfRenderer?: {
    renderPreviewPage(position: NativePosition): Promise<NativePreview>;
  };
  getClientRect(rect: number[], pageIndex: number): number[];
  _onSetOverlayPopup(
    overlay?: NativePreview & {
      type: string;
      rect: number[];
      position: NativePosition;
      destinationPosition: NativePosition;
    },
  ): void;
};
type ReaderInternals = {
  tabID: string;
  _iframeWindow?: Window;
  _internalReader?: {
    _primaryView?: NativeView;
    _secondaryView?: NativeView;
    toggleVerticalSplit(enable: boolean): void;
  };
};

describe("PDF preview lifecycle", function () {
  it("uses a Reader-rendered PNG, cleans up across 100 previews and retains a pinned preview", async function () {
    this.timeout(30000);
    const path = PathUtils.join(
      Zotero.getTempDirectory().path,
      "preview-enhancer-fixture.pdf",
    );
    await IOUtils.writeUTF8(path, fixturePDF());
    const item = await Zotero.Attachments.importFromFile({ file: path });
    const reader = (await Zotero.Reader.open(
      item.id,
    )) as unknown as ReaderInternals;
    const pref = (name: string) => `${config.prefsPrefix}.${name}`;
    try {
      const view = await until(
        () => reader._internalReader?._primaryView,
        "PDF view",
      );
      await view.initializedPromise;
      const win = reader._iframeWindow!;
      const doc = win.document;
      const clone = <T>(value: T): T => Components.utils.cloneInto(value, win);
      const rect = [59, 375, 132, 399];
      const position = { pageIndex: 0, rects: [rect] };
      const destinationPosition = { pageIndex: 0, rects: [[60, 380, 60, 380]] };
      const renderer = await until(() => view._pdfRenderer, "native renderer");
      const render = await renderer.renderPreviewPage(
        clone(destinationPosition),
      );
      assert.match(render.image, /^data:image\/png/);
      const overlay = {
        ...render,
        type: "internal-link",
        rect: Array.from(view.getClientRect(clone(rect), 0)),
        position,
        destinationPosition,
      };
      Zotero.Prefs.set(pref("popupHeight"), 200, true);
      await until(() => view._pdfPages[0]?.chars?.length, "PDF character data");
      for (let i = 0; i < 100; i++) {
        view._onSetOverlayPopup(clone(overlay));
        if (i === 0) {
          await until(
            () => doc.querySelector(".view-popup.preview-popup"),
            "native preview",
          );
          const pane = doc.querySelector(".split-view .primary-view");
          assert.isAbove(pane?.clientWidth ?? 0, 0, "Reader UI pane width");
          assert.isAbove(pane?.clientHeight ?? 0, 0, "Reader UI pane height");
          assert.isNotNull(
            doc.getElementById("zpe-fallback-popup-style"),
            "Reader style injected. " +
              Zotero.getErrors(true).slice(-7).join(" | "),
          );
        }
        const panel = await until(
          () => doc.querySelector(".zpe-panel"),
          "enhanced panel",
        );
        assert.equal(doc.querySelectorAll(".zpe-panel").length, 1);
        assert.equal(
          panel.querySelector("img")?.getAttribute("src"),
          render.image,
        );
        if (i === 0) {
          const viewport = panel.querySelector(".zpe-viewport")!;
          const expectedScroll = Math.max(
            0,
            Math.min(
              viewport.scrollHeight - viewport.clientHeight,
              render.y - viewport.clientHeight * 0.85,
            ),
          );
          assert.closeTo(
            viewport.scrollTop,
            expectedScroll,
            1,
            "Figure text selects its anchor",
          );
        }
        view._onSetOverlayPopup();
        await until(() => !doc.querySelector(".zpe-panel"), "panel cleanup");
      }

      view._onSetOverlayPopup(clone(overlay));
      const panel = await until(
        () => doc.querySelector(".zpe-panel"),
        "panel to zoom",
      );
      const controls = Array.from(
        panel.querySelectorAll("button"),
      ) as HTMLButtonElement[];
      const percent = panel.querySelector("output");
      const clear = controls.find((button) => button.textContent === "⌫")!;
      assert.isFalse(clear.disabled, "PDF fingerprint and destination resolve");
      controls.find((button) => button.textContent === "+")!.click();
      assert.equal(percent?.textContent, "120%");
      view._onSetOverlayPopup();
      await until(
        () => !doc.querySelector(".zpe-panel"),
        "panel close after zoom",
      );
      view._onSetOverlayPopup(clone(overlay));
      const restored = await until(
        () => doc.querySelector(".zpe-panel"),
        "restored panel",
      );
      assert.equal(restored.querySelector("output")?.textContent, "120%");
      const restoredControls = Array.from(
        restored.querySelectorAll("button"),
      ) as HTMLButtonElement[];
      restoredControls.find((button) => button.textContent === "⌫")!.click();
      assert.equal(restored.querySelector("output")?.textContent, "100%");
      view._onSetOverlayPopup();
      await until(
        () => !doc.querySelector(".zpe-panel"),
        "panel close after reset",
      );

      const internal = reader._internalReader!;
      internal.toggleVerticalSplit(true);
      const split = await until(
        () => internal._secondaryView,
        "second PDF view",
      );
      await split.initializedPromise;
      split._onSetOverlayPopup(
        clone({
          ...overlay,
          rect: Array.from(split.getClientRect(clone(rect), 0)),
        }),
      );
      const secondPane = (await until(
        () => doc.querySelector(".split-view .secondary-view .zpe-panel"),
        "second pane preview",
      )) as HTMLElement;
      assert.isAtMost(
        secondPane.offsetWidth,
        secondPane.parentElement!.clientWidth,
      );
      internal.toggleVerticalSplit(false);
      await until(
        () => !doc.querySelector(".zpe-panel"),
        "second pane cleanup",
      );

      Zotero.Prefs.set(pref("defaultPinned"), true, true);
      view._onSetOverlayPopup(clone(overlay));
      const pinned = await until(
        () => doc.querySelector(".zpe-panel"),
        "pinned panel",
      );
      const keyboard = win as Window & typeof globalThis;
      const panelElement = pinned as HTMLElement;
      const move = pinned.querySelector(".zpe-move") as HTMLButtonElement;
      const preview = pinned.querySelector(".zpe-viewport")!;
      const originalTop = panelElement.offsetTop;
      const scrollTop = preview.scrollTop;
      const zoom = pinned.querySelector("output")?.textContent;
      assert.isFalse(move.hidden);
      const paneHeight = panelElement.parentElement!.clientHeight;
      const direction =
        originalTop < (paneHeight - panelElement.offsetHeight) / 2
          ? "ArrowDown"
          : "ArrowUp";
      for (let i = 0; i < 100; i++) {
        move.dispatchEvent(
          new keyboard.KeyboardEvent("keydown", {
            key: direction,
            bubbles: true,
            cancelable: true,
          }),
        );
      }
      assert.notEqual(panelElement.offsetTop, originalTop);
      assert.isAtLeast(panelElement.offsetTop, 0);
      assert.isAtMost(
        panelElement.offsetTop + panelElement.offsetHeight,
        paneHeight,
      );
      assert.equal(preview.scrollTop, scrollTop);
      assert.equal(pinned.querySelector("output")?.textContent, zoom);
      view._onSetOverlayPopup();
      await until(
        () => !doc.querySelector(".view-popup.preview-popup"),
        "native close",
      );
      assert.strictEqual(doc.querySelector(".zpe-panel"), pinned);
      view._onSetOverlayPopup(clone({ ...overlay, x: overlay.x + 10 }));
      await until(
        () => doc.querySelector(".view-popup.preview-popup"),
        "replacement native preview",
      );
      assert.strictEqual(doc.querySelector(".zpe-panel"), pinned);
      doc.dispatchEvent(
        new keyboard.KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
      assert.isNull(
        doc.querySelector(".zpe-panel"),
        "Escape closes a pinned preview",
      );
      view._onSetOverlayPopup();
      await until(
        () => !doc.querySelector(".view-popup.preview-popup"),
        "closed native preview",
      );
      view._onSetOverlayPopup(clone(overlay));
      await until(
        () => doc.querySelector(".zpe-panel"),
        "reopened pinned preview",
      );
      Zotero.Prefs.set(pref("enhancePreview"), false, true);
      assert.isNull(doc.querySelector(".zpe-panel"));
      assert.isNotNull(
        doc.querySelector(".view-popup.preview-popup:not([data-zpe-source])"),
      );
      Zotero.Prefs.clear(pref("enhancePreview"), true);
      await until(
        () => doc.querySelector(".zpe-panel"),
        "preview restored by pref",
      );

      const { AddonManager } = ChromeUtils.importESModule(
        "resource://gre/modules/AddonManager.sys.mjs",
      );
      const plugin = await AddonManager.getAddonByID(config.addonID);
      assert.isNotNull(plugin);
      try {
        await plugin.disable();
        assert.isNull(
          doc.querySelector(".zpe-panel"),
          "plugin shutdown removes enhanced UI",
        );
        assert.isNull(doc.getElementById("zpe-fallback-popup-style"));
        assert.isNotNull(
          doc.querySelector(".view-popup.preview-popup:not([data-zpe-source])"),
        );
      } finally {
        await plugin.enable();
      }
      await until(
        () => doc.querySelector(".zpe-panel"),
        "preview restored after re-enable",
      );
    } finally {
      Zotero.Prefs.clear(pref("defaultPinned"), true);
      Zotero.Prefs.clear(pref("enhancePreview"), true);
      Zotero.Prefs.clear(pref("previewHistory"), true);
      Zotero.Prefs.clear(pref("popupHeight"), true);
      Zotero.getMainWindow().Zotero_Tabs.close(reader.tabID);
      await item.eraseTx();
      await IOUtils.remove(path);
    }
  });
});
