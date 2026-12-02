const API = typeof browser !== "undefined" ? browser : chrome;
const magnetCapturePermission = { origins: ["https://*/*"] };
const magnetCaptureScript = {
  id: "magnet-capture",
  matches: ["http://*/*", "https://*/*"],
  js: ["magnet-capture.js"],
  allFrames: true,
  runAt: "document_start"
};
let magnetCaptureChange = Promise.resolve();

function normalizeReceiver(receiver) {
  const host = String(receiver.host || "").trim();
  const port = String(receiver.port || "").trim();
  if (!host || !port) {
    throw new Error("Configure the Pi address and receiver port in extension settings.");
  }

  const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(host)
    ? host
    : `http://${host}`;
  const url = new URL(withProtocol);
  url.protocol = "http:";
  url.pathname = "/";
  url.search = "";
  url.hash = "";
  url.hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (!url.port) {
    url.port = port;
  }
  return url.origin + "/api/torrents";
}

async function getConfig() {
  return await API.storage.local.get(["receiverHost", "receiverPort", "sharedSecret"]);
}

function normalizeMagnetUri(uri) {
  if (typeof uri !== "string") return uri;

  return uri.replace(/^(magnet:\?)([^#]*)/i, (_match, prefix, query) => {
    // Pasted links can contain literal spaces and escaped tracker addresses.
    const normalizedQuery = query.replace(
      /((?:^|&)tr=(?:https?|udp))\\?:\/\/([^/?&]*)/gi,
      (_tracker, scheme, authority) => `${scheme}://${authority.replace(/\\\./g, ".")}`
    );
    return prefix + normalizedQuery.replace(/ /g, "%20");
  });
}

async function submitUri(uri) {
  const config = await getConfig();
  const secret = String(config.sharedSecret || "").trim();
  if (!secret) {
    throw new Error("Configure the shared secret in extension settings.");
  }

  const endpoint = normalizeReceiver({
    host: config.receiverHost,
    port: config.receiverPort
  });

  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${secret}`
      },
      body: JSON.stringify({ uri: normalizeMagnetUri(uri) })
    });
  } catch (_error) {
    throw new Error(`Could not reach the Raspberry Pi receiver at ${endpoint}. ` +
      "Check the LAN address, port, and receiver service.");
  }

  let payload = {};
  try {
    payload = (await response.json()) || {};
  } catch (_error) {
    // The HTTP status and a generic message below are more useful than no feedback.
  }

  if (!response.ok) {
    throw new Error(payload.error || `Receiver rejected the request (${response.status}).`);
  }
  if (response.status !== 202 || payload.status !== "queued" ||
      typeof payload.id !== "string" || !payload.id.trim()) {
    throw new Error("The receiver returned an unexpected response.");
  }
  return payload;
}

function setMagnetCapture(enabled, { releasePermission = true } = {}) {
  // Settings tabs and Firefox's permission manager can update this concurrently.
  const change = magnetCaptureChange.then(async () => {
    if (enabled && !await API.permissions.contains(magnetCapturePermission)) {
      throw new Error("Allow Firefox website access to enable magnet capture.");
    }

    const filter = { ids: [magnetCaptureScript.id] };
    const [registered] = await API.scripting.getRegisteredContentScripts(filter);
    if (enabled && !registered) {
      await API.scripting.registerContentScripts([magnetCaptureScript]);
    } else if (!enabled && registered) {
      await API.scripting.unregisterContentScripts(filter);
    }
    await API.storage.local.set({ autoCaptureMagnet: enabled });
    if (!enabled && releasePermission) await API.permissions.remove(magnetCapturePermission);
  });
  magnetCaptureChange = change.catch(() => {});
  return change;
}

API.runtime.onInstalled.addListener(async () => {
  API.contextMenus.create({
    id: "send-torrent-link",
    title: "Send link to Raspberry Pi",
    contexts: ["link"]
  });
  const { autoCaptureMagnet } = await API.storage.local.get("autoCaptureMagnet");
  if (autoCaptureMagnet) {
    await setMagnetCapture(await API.permissions.contains(magnetCapturePermission));
  }
});

API.permissions.onRemoved.addListener(async ({ origins }) => {
  if (!origins?.includes(magnetCapturePermission.origins[0])) return;
  await setMagnetCapture(false, { releasePermission: false });
});

async function submitWithBadge(uri) {
  await API.action.setBadgeText({ text: "…" });
  try {
    const payload = await submitUri(uri);
    await API.action.setTitle({ title: "Torrent accepted by the Raspberry Pi" });
    await API.action.setBadgeText({ text: "OK" });
    return payload;
  } catch (error) {
    await API.action.setTitle({ title: error.message });
    await API.action.setBadgeText({ text: "!" });
    throw error;
  }
}

API.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId !== "send-torrent-link" || !info.linkUrl) return;
  try {
    await submitWithBadge(info.linkUrl);
  } catch (_error) {
    // The toolbar reports the failure.
  }
});

async function submitCapturedMagnet(uri) {
  const { autoCaptureMagnet } = await API.storage.local.get("autoCaptureMagnet");
  if (!autoCaptureMagnet || typeof uri !== "string" || !uri.startsWith("magnet:")) {
    throw new Error("The magnet link was not sent. Check the auto capture setting.");
  }
  return await submitWithBadge(uri);
}

API.runtime.onMessage.addListener((message, sender, sendResponse) => {
  let operation;
  switch (message.type) {
    case "submit-uri":
      operation = submitUri(message.uri);
      break;
    case "submit-captured-magnet":
      operation = submitCapturedMagnet(message.uri);
      break;
    case "set-magnet-capture":
      if (sender.url !== API.runtime.getURL("options.html") ||
          typeof message.enabled !== "boolean") return;
      operation = setMagnetCapture(message.enabled);
      break;
    default:
      return;
  }
  operation
    .then((payload) => sendResponse({ ok: true, payload }))
    .catch((error) => sendResponse({ ok: false, error: error.message }));
  return true;
});
