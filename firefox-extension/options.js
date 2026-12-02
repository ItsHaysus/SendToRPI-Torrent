const API = typeof browser !== "undefined" ? browser : chrome;
const host = document.getElementById("host");
const port = document.getElementById("port");
const secret = document.getElementById("secret");
const result = document.getElementById("result");
const autoCaptureMagnet = document.getElementById("auto-capture-magnet");
const magnetCaptureResult = document.getElementById("magnet-capture-result");

async function load() {
  const config = await API.storage.local.get([
    "receiverHost",
    "receiverPort",
    "sharedSecret",
    "autoCaptureMagnet"
  ]);
  host.value = config.receiverHost || "";
  port.value = config.receiverPort || "8787";
  secret.value = config.sharedSecret || "";
  autoCaptureMagnet.checked = config.autoCaptureMagnet === true;
  autoCaptureMagnet.disabled = false;
}

document.getElementById("save").addEventListener("click", async () => {
  const receiverPort = Number(port.value);
  if (!host.value.trim()) {
    result.textContent = "Enter the Pi LAN address.";
    result.className = "error";
    return;
  }
  if (!Number.isInteger(receiverPort) || receiverPort < 1 || receiverPort > 65535) {
    result.textContent = "Enter a valid receiver port.";
    result.className = "error";
    return;
  }
  if (!secret.value) {
    result.textContent = "Enter a shared secret.";
    result.className = "error";
    return;
  }

  await API.storage.local.set({
    receiverHost: host.value.trim(),
    receiverPort: String(receiverPort),
    sharedSecret: secret.value
  });
  result.textContent = "Settings saved.";
  result.className = "success";
});

autoCaptureMagnet.addEventListener("change", async () => {
  const enabled = autoCaptureMagnet.checked;
  autoCaptureMagnet.disabled = true;
  magnetCaptureResult.textContent = "";
  try {
    if (enabled && !await API.permissions.request({ origins: ["https://*/*"] })) {
      autoCaptureMagnet.checked = false;
      magnetCaptureResult.textContent = "Allow Firefox website access to enable magnet capture.";
      return;
    }
    const response = await API.runtime.sendMessage({ type: "set-magnet-capture", enabled });
    if (!response.ok) throw new Error(response.error);
    magnetCaptureResult.textContent = enabled ? "Magnet capture enabled." : "Magnet capture disabled.";
    if (enabled) {
      window.alert(
        "To send magnets from website buttons, open Firefox Settings → General → Applications.\n\n" +
        "Find magnet and select Use Send to Raspberry Pi."
      );
    }
  } catch (error) {
    const config = await API.storage.local.get("autoCaptureMagnet");
    autoCaptureMagnet.checked = config.autoCaptureMagnet === true;
    magnetCaptureResult.textContent = error.message || "Could not change the magnet capture setting.";
  } finally {
    autoCaptureMagnet.disabled = false;
  }
});

API.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.autoCaptureMagnet) {
    autoCaptureMagnet.checked = changes.autoCaptureMagnet.newValue === true;
  }
});

load();
