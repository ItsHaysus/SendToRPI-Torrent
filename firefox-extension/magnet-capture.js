(() => {
  let enabled;
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.autoCaptureMagnet) {
      enabled = changes.autoCaptureMagnet.newValue === true;
    }
  });
  browser.storage.local.get("autoCaptureMagnet").then(({ autoCaptureMagnet }) => {
    enabled ??= autoCaptureMagnet === true;
  });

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
      const response = await browser.runtime.sendMessage({ type: "submit-captured-magnet", uri });
      if (!response.ok) window.alert(response.error);
    } catch (_error) {
      window.alert("Could not send the magnet link to the Raspberry Pi.");
    }
  }, { capture: true });
})();
