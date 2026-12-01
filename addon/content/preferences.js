/* global document, MutationObserver, Zotero */

(() => {
  const ADDON_REF = "__addonRef__";
  const ROOT_ID = `${ADDON_REF}-prefs`;
  const DISABLE_PREVIEW_ID = `zotero-prefpane-${ADDON_REF}-disablePreview`;
  const RELATED_CONTROL_IDS = [
    `zotero-prefpane-${ADDON_REF}-lockPopupSize`,
    `zotero-prefpane-${ADDON_REF}-popupWidth`,
    `zotero-prefpane-${ADDON_REF}-popupHeight`,
  ];

  function init() {
    const root = document.getElementById(ROOT_ID);
    if (!root || root.dataset.resizePrefsBound === "true") {
      return Boolean(root);
    }

    const disablePreview = document.getElementById(DISABLE_PREVIEW_ID);
    if (!disablePreview) {
      return false;
    }

    root.dataset.resizePrefsBound = "true";

    const updateRelatedControls = () => {
      const disabled = Boolean(disablePreview.checked);
      root.toggleAttribute("data-preview-disabled", disabled);

      for (const id of RELATED_CONTROL_IDS) {
        const control = document.getElementById(id);
        if (!control) {
          continue;
        }

        control.disabled = disabled;
        if (disabled) {
          control.setAttribute("disabled", "true");
        } else {
          control.removeAttribute("disabled");
        }

        const row = control.closest(".size-pref") || control;
        row.toggleAttribute("data-disabled-by-preview", disabled);
      }
    };

    disablePreview.addEventListener("command", updateRelatedControls);
    disablePreview.addEventListener("change", updateRelatedControls);
    disablePreview.addEventListener(
      "syncfrompreference",
      updateRelatedControls,
    );
    disablePreview.addEventListener("synctopreference", updateRelatedControls);
    const prefix = "__prefsPrefix__";
    const status = root.querySelector("#zpe-pref-status");
    const announce = (id) =>
      document.l10n.setAttributes(status, `${ADDON_REF}-pref-${id}`);
    root.querySelector("#zpe-clear-history").addEventListener("click", () => {
      Zotero.Prefs.clear(`${prefix}.previewHistory`, true);
      announce("history-cleared");
    });
    root
      .querySelector("#zpe-restore-defaults")
      .addEventListener("click", () => {
        for (const control of root.querySelectorAll("[preference]")) {
          const name = control.getAttribute("preference");
          Zotero.Prefs.clear(
            name.startsWith(prefix + ".") ? name : `${prefix}.${name}`,
            true,
          );
        }
        announce("defaults-restored");
      });
    updateRelatedControls();
    return true;
  }

  if (init()) {
    return;
  }

  const observer = new MutationObserver(() => {
    if (init()) {
      observer.disconnect();
    }
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
})();
