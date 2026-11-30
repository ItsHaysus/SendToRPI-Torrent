(() => {
  const API = typeof browser !== "undefined" ? browser : chrome;
  let enabled = false;
  let settingRevision = 0;

  async function refreshSetting() {
    const revision = ++settingRevision;
    let autoCaptureMagnet = false;
    try {
      ({ autoCaptureMagnet } = await API.storage.local.get(["autoCaptureMagnet"]));
    } catch (_error) {
      // Leave links alone if Safari cannot read the setting.
    }
    if (revision === settingRevision) enabled = autoCaptureMagnet === true;
  }

  API.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.autoCaptureMagnet) {
      settingRevision += 1;
      enabled = changes.autoCaptureMagnet.newValue === true;
    }
  });
  // A tab may have been suspended when the setting changed.
  window.addEventListener("pageshow", refreshSetting);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshSetting();
  });
  refreshSetting();

  window.addEventListener("click", async (event) => {
    if (!enabled || !event.isTrusted || event.defaultPrevented || !event.cancelable ||
        event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }

    const anchor = event.composedPath().find(
      (node) => node instanceof HTMLAnchorElement && node.hasAttribute("href")
    );
    if (anchor?.protocol !== "magnet:") return;
    const uri = anchor.href;

    const sendToPi = window.confirm(
      "Send this magnet link to your Raspberry Pi?\n\nCancel to open it as usual."
    );
    if (!sendToPi) return;

    // Stop the default launch and page click handlers before the request starts.
    event.preventDefault();
    event.stopImmediatePropagation();

    try {
      const response = await API.runtime.sendMessage({ type: "submit-captured-magnet", uri });
      if (!response.ok) window.alert(response.error);
    } catch (_error) {
      window.alert("Could not send the magnet link to the Raspberry Pi.");
    }
  }, { capture: true });
})();
